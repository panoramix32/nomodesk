// The attachments module (SPEC §5, §7, §8, ADR-7, ADR-8):
//   POST   /events/:eventId/attachments      multipart `file` -> 201 AttachmentSchema, audit `upload`
//   GET    /attachments/:attachmentId/download  the stored bytes, streamed, audit `download` before the first byte
//   DELETE /attachments/:attachmentId          204, audit `delete`; the object goes after commit
// It also installs `app.storage` (the ObjectStore of STORAGE_DRIVER, or the double a test injects), the `storage` health
// check, and the event-delete hook that removes an entry's objects after its delete has committed.
//
// The outer plugin is wrapped with fastify-plugin so `app.storage` and the onReady hook live on the root instance; the
// routes and @fastify/multipart sit in an encapsulated child, so no other route accepts multipart bodies.
// No file name, key or byte ever goes to a log line or into audit meta: failures are logged by attachment or event id
// and a short error code only.
import type { Readable } from "node:stream";
import multipart from "@fastify/multipart";
import { PROBLEM_CODES, routes } from "@nomodesk/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { withTransaction, type Tx } from "../../db/client.js";
import { auditEntryFor } from "../../lib/audit.js";
import { problem } from "../../lib/problem.js";
import { defineRoute } from "../../lib/route.js";
import { requireAuth } from "../practice/auth.js";
import { isGone, receiveUploadGuarded } from "./receive.js";
import { attachmentsRepo, type AttachmentRow } from "./repo.js";
import { contentDisposition, detectType, nameForType, safeFileName, servedContentType, sha256Hex } from "./rules.js";
import { attachmentsService, storageProblem, type AfterCommit, type OrphanReporter } from "./service.js";
import { createObjectStore } from "./storage/index.js";
import { OffObjectStore } from "./storage/off.js";
import { toStorageError, type ObjectStore } from "./storage/types.js";
import { UploadGate, UploadInterrupted } from "./upload-gate.js";

declare module "fastify" {
  interface FastifyInstance {
    /** The object store of attachments (SPEC §8); `OffObjectStore` with STORAGE_DRIVER=off. */
    storage: ObjectStore;
    /** The per-practice upload gate: limits and read-only counters (`stats()`), numbers only. */
    uploadGate: UploadGate;
  }
}

/** The answer of an attachment as the contract shapes it (the key never leaves the API). */
function toAttachment(row: AttachmentRow) {
  return {
    id: row.id,
    eventId: row.eventId,
    matterId: row.matterId,
    clientId: row.clientId,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    sha256: row.sha256,
    uploadedBy: row.uploadedBy,
    createdAt: row.createdAt.toISOString(),
  };
}

async function runAfterCommit(callback: AfterCommit, request: FastifyRequest): Promise<void> {
  try {
    await callback();
  } catch (error) {
    request.log.error({ errorCode: toStorageError(error).causeCode }, "attachments: an after-commit step failed");
  }
}

async function attachmentRoutes(app: FastifyInstance): Promise<void> {
  const storage = createObjectStore(app.config, app.injected.storage);
  app.decorate("storage", storage);
  app.health.register("storage", () => storage.status());

  const orphaned: OrphanReporter = (report) => {
    app.log.error(
      { attachmentId: report.attachmentId, reason: report.reason, errorCode: report.errorCode },
      "attachments: a stored object was left without its row",
    );
  };

  // The events module loads after this one (name order); its hook registry exists once the app is ready. Without it an
  // event delete would drop the rows and leave every object behind, so the app refuses to start.
  app.addHook("onReady", async () => {
    if (!app.hasDecorator("eventDeleteHooks")) {
      throw new Error("attachments: app.eventDeleteHooks is missing; the events module must be loaded with attachments");
    }
    app.eventDeleteHooks.add((tx: Tx, eventId: string) =>
      attachmentsService.deleteForEvent(tx, eventId, { store: app.storage, onOrphan: orphaned }),
    );
  });

  const gate = new UploadGate({}, (practiceId) =>
    app.log.error({ practiceId }, "attachments: an upload slot was held past its lease and has been released"),
  );
  app.decorate("uploadGate", gate);

  await app.register(async (scope) => {
    await scope.register(multipart, {
      limits: { fileSize: app.config.UPLOAD_MAX_BYTES, files: 1, fields: 0, parts: 1 },
      throwFileSizeLimit: false,
    });

    defineRoute(scope, routes.attachmentUpload, async (request, reply) => {
      const auth = requireAuth(request);
      const { eventId } = request.params;
      if (storage instanceof OffObjectStore) throw problem(503, PROBLEM_CODES.storageUnavailable);

      // The client going away before its body is complete aborts the upload, queued or reading; once the body is in,
      // the upload finishes (and its slot is released by the finally below).
      const raw = request.raw;
      const socket = raw.socket;
      const gone = new AbortController();
      let bodyReceived = false;
      const onClose = () => {
        if (!bodyReceived && raw.complete !== true) gone.abort();
      };
      raw.on("close", onClose);
      socket?.on("close", onClose);
      try {
        if (isGone(raw)) throw new UploadInterrupted("client-aborted");
        await attachmentsService.precheckUpload(app.db, auth, eventId);

        // A slot of the practice before the body is read: memory is bounded by the gate (see upload-gate.ts).
        const slot = await gate.acquire(auth.practiceId, gone.signal, () => !isGone(raw));
        try {
          const limits = gate.limits;
          const received = await receiveUploadGuarded(request, app.config.UPLOAD_MAX_BYTES, {
            signal: gone.signal,
            idleMs: limits.bodyIdleMs,
            totalMs: limits.bodyTotalMs,
          });
          bodyReceived = true;
          const provisional = safeFileName(received.fileName, "");
          const type = await detectType(received.bytes, provisional);
          if (!type) throw problem(415, PROBLEM_CODES.uploadType);
          // The stored name carries an extension of the detected type (SEC-2): a.html holding PDF bytes -> a.html.pdf.
          const fileName = nameForType(safeFileName(received.fileName, type.ext), type.mime);

          const row = await attachmentsService.storeUpload(
            {
              db: app.db,
              store: storage,
              quotaBytes: app.config.STORAGE_QUOTA_BYTES,
              onOrphan: orphaned,
              audit: (tx, created) =>
                app.audit.record(
                  tx,
                  auditEntryFor(request, {
                    action: "upload",
                    entityType: "attachment",
                    entityId: created.id,
                    clientId: created.clientId,
                    matterId: created.matterId,
                  }),
                ),
            },
            auth,
            eventId,
            { bytes: received.bytes, fileName, mimeType: type.mime, sha256: sha256Hex(received.bytes) },
          );
          return toAttachment(row);
        } finally {
          slot.release();
        }
      } catch (error) {
        if (!(error instanceof UploadInterrupted)) throw error;
        // The client is gone or its body stalled: drop the connection and answer nothing more.
        request.log.warn({ eventId, practiceId: auth.practiceId, reason: error.reason }, "attachments: upload interrupted");
        reply.hijack();
        raw.destroy();
        return reply;
      } finally {
        raw.off("close", onClose);
        socket?.off("close", onClose);
      }
    });

    defineRoute(scope, routes.attachmentDownload, async (request, reply) => {
      const auth = requireAuth(request);
      const { attachmentId } = request.params;
      const row = await attachmentsRepo.getForPractice(app.db, auth.practiceId, attachmentId);
      if (!row) throw problem(404, PROBLEM_CODES.notFound);

      let body: Readable;
      try {
        body = await storage.get(row.storageKey);
      } catch (error) {
        const mapped = toStorageError(error);
        request.log.error({ attachmentId, kind: mapped.kind, errorCode: mapped.causeCode }, "attachments: download failed");
        throw storageProblem(mapped);
      }
      // Fail closed: the download is audited before the first byte; without the row nothing is sent.
      try {
        await app.audit.record(
          app.db,
          auditEntryFor(request, {
            action: "download",
            entityType: "attachment",
            entityId: row.id,
            clientId: row.clientId,
            matterId: row.matterId,
          }),
        );
      } catch (error) {
        body.destroy();
        throw error;
      }
      body.on("error", (error: unknown) => {
        request.log.error({ attachmentId, errorCode: toStorageError(error).causeCode }, "attachments: download interrupted");
      });

      return reply
        .code(200)
        .header("content-type", servedContentType(row.mimeType))
        // Rows stored before SEC-2 may still hold a name of another type; the served name never does.
        .header("content-disposition", contentDisposition(nameForType(row.fileName, row.mimeType)))
        .header("x-content-type-options", "nosniff")
        .header("content-security-policy", "default-src 'none'; sandbox")
        .header("cache-control", "private, no-store")
        .send(body);
    });

    defineRoute(scope, routes.attachmentDelete, async (request) => {
      const auth = requireAuth(request);
      const { attachmentId } = request.params;
      if (storage instanceof OffObjectStore) throw problem(503, PROBLEM_CODES.storageUnavailable);
      const deleted = await withTransaction(app.db, (tx) =>
        attachmentsService.deleteAttachment(tx, auth, attachmentId, {
          store: storage,
          onOrphan: orphaned,
          audit: (auditTx, row) =>
            app.audit.record(
              auditTx,
              auditEntryFor(request, {
                action: "delete",
                entityType: "attachment",
                entityId: row.id,
                clientId: row.clientId,
                matterId: row.matterId,
              }),
            ),
        }),
      );
      // Committed: the object goes now; a failure leaves an orphaned object, reported by id, and the answer stays 204.
      await runAfterCommit(deleted.afterCommit, request);
    });
  });
}

export default fp(attachmentRoutes, { name: "nomodesk-attachments", fastify: "5.x" });
