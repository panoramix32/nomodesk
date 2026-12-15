// The privacy module (SPEC §5, §6.1, §7, §8, §11.2):
//   GET    /clients/:clientId/export  admin; streamed ZIP (archive.ts), 5 per hour per person, audit `export` first
//   DELETE /clients/:clientId         admin; `{ confirmName }` must equal the client's exact name; one transaction for
//                                     every row, stored objects after COMMIT; one audit row `delete` with counts
//   GET    /me/export                 any signed-in person; own profile and own audit rows; audit `export` first
//   DELETE /users/:personId           admin; removes login, credential, sessions, links, e-mail and calendar feed,
//                                     sets the person inactive; last-admin guard first; one audit row `remove`
//
// Rules every handler here keeps:
//   - admin routes are refused by the default-deny hook before the body is read and checked again (`requireAdmin`);
//   - practice scope: a client or person of another practice answers the same 404 as an unknown id;
//   - fail closed: an export's audit row is written before the first byte; when the insert fails nothing is sent;
//   - nothing privileged in logs or audit rows: ids, error codes and counts only, never a client name, a note, a file
//     name or a storage key;
//   - every answer that carries personal data is `Cache-Control: no-store`.
import { routes } from "@nomodesk/shared";
import { ZipArchive } from "archiver";
import type { FastifyInstance } from "fastify";
import { withTransaction } from "../../db/client.js";
import { auditEntryFor } from "../../lib/audit.js";
import { PROBLEM_CODES, problem } from "../../lib/problem.js";
import { limit } from "../../lib/rate-limit.js";
import { defineRoute } from "../../lib/route.js";
import { safeErrorCode, toStorageError } from "../attachments/storage/types.js";
import { OffObjectStore } from "../attachments/storage/index.js";
import type { OrphanReporter } from "../attachments/service.js";
import { auditRepo } from "../audit/repo.js";
import { runAfterCommit } from "../events/hooks.js";
import { peopleRepo } from "../people/repo.js";
import { requireAdmin } from "../people/guard.js";
import { requireAuth } from "../practice/auth.js";
import { writeClientArchive } from "./archive.js";
import { exportDisposition } from "./names.js";
import {
  buildMyDataExport,
  CLIENT_EXPORT_LIMIT,
  collectClientExport,
  deleteClientRows,
  planClientArchive,
  removeUserRows,
  withConflictRetry,
} from "./service.js";

export default async function privacyRoutes(app: FastifyInstance): Promise<void> {
  const exportLimit = limit(app, CLIENT_EXPORT_LIMIT);

  const orphaned: OrphanReporter = (report) => {
    app.log.error(
      { attachmentId: report.attachmentId, reason: report.reason, errorCode: report.errorCode },
      "privacy: a stored object of a deleted client was left without its row",
    );
  };

  // GET /clients/:clientId/export: the rows are read in one snapshot, the audit row is written, and only then do the
  // headers and the ZIP go out. The files are streamed one at a time (archive.ts).
  defineRoute(app, routes.clientExport, async (request, reply) => {
    const auth = requireAdmin(request);
    await exportLimit.consume(request);
    const { clientId } = request.params;
    const data = await collectClientExport(app.db, auth.practiceId, clientId);
    if (!data) throw problem(404, PROBLEM_CODES.notFound);
    if (data.attachments.length > 0 && app.storage instanceof OffObjectStore) {
      throw problem(503, PROBLEM_CODES.storageUnavailable);
    }
    const plan = planClientArchive(data, new Date());
    await app.audit.record(
      app.db,
      auditEntryFor(request, { action: "export", entityType: "client", entityId: clientId, clientId, meta: plan.counts }),
    );

    const archive = new ZipArchive({ zlib: { level: 6 } });
    void writeClientArchive(archive, plan, app.storage, {
      missing: (attachmentId) =>
        request.log.warn({ clientId, attachmentId }, "privacy: an exported attachment has no stored object"),
      failed: (error, attachmentId) =>
        request.log.error(
          { clientId, attachmentId, errorCode: toStorageError(error).causeCode ?? safeErrorCode(error) },
          "privacy: client export stopped; the archive was cut off",
        ),
    });
    return reply
      .header("content-disposition", exportDisposition(clientId))
      .header("cache-control", "no-store")
      .header("x-content-type-options", "nosniff")
      .send(archive);
  });

  // DELETE /clients/:clientId: rows in one transaction (service.ts, client row locked first), the audit row in the same
  // transaction, the stored objects after COMMIT. A transaction that lost a deadlock to a concurrent upload rolled back
  // completely and runs again (at most three attempts).
  defineRoute(app, routes.clientDelete, async (request) => {
    const auth = requireAdmin(request);
    const { clientId } = request.params;
    const deleted = await withConflictRetry(() =>
      withTransaction(app.db, async (tx) => {
        const result = await deleteClientRows(
          tx,
          { practiceId: auth.practiceId, clientId, confirmName: request.body.confirmName },
          {
            store: app.storage,
            storageAvailable: !(app.storage instanceof OffObjectStore),
            onOrphan: orphaned,
            eventDeleteHooks: app.eventDeleteHooks,
          },
        );
        await app.audit.record(
          tx,
          auditEntryFor(request, { action: "delete", entityType: "client", entityId: clientId, clientId, meta: { ...result.counts } }),
        );
        return result;
      }),
    );
    // Committed: the objects go now. Each callback reports its own failures by attachment id; the answer stays 204.
    await runAfterCommit(deleted.afterCommit, (index, error) =>
      request.log.error({ clientId, index, errorCode: toStorageError(error).causeCode }, "privacy: an after-commit step failed"),
    );
  });

  // GET /me/export: the caller's own profile and own audit rows, recorded before the answer is sent.
  defineRoute(app, routes.meExport, async (request, reply) => {
    const auth = requireAuth(request);
    const person = await peopleRepo.getById(app.db, auth.practiceId, auth.personId);
    if (!person) throw problem(404, PROBLEM_CODES.notFound);
    const rows = await auditRepo.listForActor(app.db, auth.practiceId, auth.personId);
    await app.audit.record(
      app.db,
      auditEntryFor(request, { action: "export", entityType: "person", entityId: auth.personId, meta: { count: rows.length } }),
    );
    reply.header("cache-control", "no-store");
    return buildMyDataExport(person, rows, new Date());
  });

  // DELETE /users/:personId: one transaction with the last-admin guard first and one `remove` row; a person already
  // removed answers 204 again and writes nothing.
  defineRoute(app, routes.userRemove, async (request) => {
    const auth = requireAdmin(request);
    const { personId } = request.params;
    await withTransaction(app.db, async (tx) => {
      const removed = await removeUserRows(
        tx,
        { practiceId: auth.practiceId, personId },
        { deleteAuthUser: (t, authUserId) => app.authAdmin.deleteAuthUser(t, authUserId) },
      );
      if (!removed) return;
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "remove",
          entityType: "person",
          entityId: personId,
          meta: { fields: removed.fields, feedCount: removed.feedCount },
        }),
      );
    });
  });
}
