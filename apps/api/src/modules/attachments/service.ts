// Attachments (SPEC §8): storing an upload, deleting one, and removing the objects of a deleted event or client. Framework
// free: the store, the audit call and the reporter of orphaned objects are passed in.
//
// Order and failure rules.
// - Upload (`storeUpload`), with no database connection or lock held during storage I/O:
//   1. cheap checks without locks: the event is in the practice, its matter active, the event below ten files, the
//      practice below its quota with this file (an obviously refused upload never writes an object);
//   2. the object is written (no transaction open);
//   3. one short transaction: the event row is locked, the matter share-locked and checked active, the practice's
//      uploads serialised by an advisory lock, the per-event count and the quota RE-CHECKED, the row inserted and the
//      audit row recorded. The re-check under the lock keeps both limits exact under concurrent uploads;
//   4. if the transaction refuses or fails before COMMIT is sent (nothing can have committed), the object is removed
//      again (best effort; a failed removal is reported by attachment id). If COMMIT itself fails the outcome is
//      unknown: the row may exist, so the object is kept and reported as possibly orphaned, never deleted on a guess.
//   A row therefore never points at a missing object; at worst an object is orphaned, and that is reported by id.
// - Delete (one attachment, an event, a client): the rows go in the transaction, the objects only after it committed,
//   through the returned after-commit callback. A failed object removal leaves an orphaned object (reported by
//   attachment id only), never a row without its file.
import { randomUUID } from "node:crypto";
import { ATTACHMENT_LIMITS, PROBLEM_CODES } from "@nomodesk/shared";
import { withTransaction, type Db, type Tx } from "../../db/client.js";
import { problem, type AppError } from "../../lib/problem.js";
import type { AuthContext } from "../../lib/types.js";
import { eventsRepo } from "../events/repo.js";
import { mattersRepo } from "../matters/repo.js";
import { attachmentsRepo, type AttachmentRow } from "./repo.js";
import { attachmentKey } from "./storage/keys.js";
import { toStorageError, type ObjectStore, type StorageError } from "./storage/types.js";

/** The entry moved to another matter between the pre-check and the transaction (the key would name the old one). */
export const UPLOAD_CONFLICT = "upload.conflict";

/** Runs once the transaction has committed. */
export type AfterCommit = () => Promise<void>;

/** Why an object may be left without a row; only ids and a short error code are reported, never a key or a name. */
export interface OrphanReport {
  attachmentId: string;
  reason: "delete-failed" | "cleanup-failed" | "commit-unknown";
  errorCode: string | null;
}

export type OrphanReporter = (report: OrphanReport) => void;

/** The upload's file after streaming and sniffing. */
export interface ReceivedFile {
  bytes: Buffer;
  fileName: string;
  mimeType: string;
  sha256: string;
}

/** Runs `fn` in one transaction; resolves once COMMIT succeeded. */
export type TransactionRunner = <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>;

export interface UploadDeps {
  db: Db;
  store: ObjectStore;
  quotaBytes: number;
  /** Records the `upload` audit row in the upload's transaction. */
  audit: (tx: Tx, row: AttachmentRow) => Promise<void>;
  onOrphan: OrphanReporter;
  /** The id of the new attachment (tests); a random uuid by default. */
  newId?: () => string;
  /** The transaction runner (tests simulate a lost COMMIT); `withTransaction(db, …)` by default. */
  transaction?: TransactionRunner;
}

/** The problem answered for a failed store call: switched off or unreachable is 503 `storage.unavailable`. */
export function storageProblem(error: StorageError): AppError {
  if (error.kind === "not-found") return problem(404, PROBLEM_CODES.notFound);
  return problem(503, PROBLEM_CODES.storageUnavailable);
}

export interface UploadTarget {
  matterId: string;
  clientId: string;
}

/**
 * The refusals that need no lock: 404 for an event outside the practice, 409 `matter.archived`, 409
 * `event.too-many-files`, and with `sizeBytes` 413 `storage.quota-exceeded`. Answered before the body is read (without
 * a size) and again before the object is written (with it). The authoritative checks run under the locks.
 */
export async function precheckUpload(db: Db | Tx, auth: AuthContext, eventId: string, quota?: { sizeBytes: number; quotaBytes: number }): Promise<UploadTarget> {
  const context = await attachmentsRepo.eventContext(db, auth.practiceId, eventId);
  if (!context) throw problem(404, PROBLEM_CODES.notFound);
  if (!context.active) throw problem(409, PROBLEM_CODES.matterArchived);
  if ((await attachmentsRepo.countForEvent(db, auth.practiceId, eventId)) >= ATTACHMENT_LIMITS.perEvent) {
    throw problem(409, PROBLEM_CODES.eventTooManyFiles);
  }
  if (quota && (await attachmentsRepo.usedBytes(db, auth.practiceId)) + quota.sizeBytes > quota.quotaBytes) {
    throw problem(413, PROBLEM_CODES.storageQuotaExceeded);
  }
  return { matterId: context.matterId, clientId: context.clientId };
}

/** Removes the object of an upload whose transaction surely did not commit; a failure is reported, never thrown. */
async function removeUncommitted(deps: UploadDeps, attachmentId: string, key: string): Promise<void> {
  try {
    await deps.store.delete(key);
  } catch (error) {
    deps.onOrphan({ attachmentId, reason: "cleanup-failed", errorCode: toStorageError(error).causeCode });
  }
}

/** Stores one upload (see the order and failure rules above) and returns its row. */
export async function storeUpload(deps: UploadDeps, auth: AuthContext, eventId: string, file: ReceivedFile): Promise<AttachmentRow> {
  const target = await precheckUpload(deps.db, auth, eventId, { sizeBytes: file.bytes.length, quotaBytes: deps.quotaBytes });
  const attachmentId = (deps.newId ?? randomUUID)();
  const key = attachmentKey({ practiceId: auth.practiceId, clientId: target.clientId, matterId: target.matterId, attachmentId });
  try {
    await deps.store.put(key, file.bytes, file.mimeType);
  } catch (error) {
    throw storageProblem(toStorageError(error));
  }

  const run: TransactionRunner = deps.transaction ?? ((fn) => withTransaction(deps.db, fn));
  // True once the callback has finished: from then on only COMMIT is outstanding and a failure has an unknown outcome.
  let bodyDone = false;
  try {
    return await run(async (tx) => {
      const event = await eventsRepo.lockForWrite(tx, auth.practiceId, eventId);
      if (!event) throw problem(404, PROBLEM_CODES.notFound);
      await eventsRepo.lockMatterShared(tx, auth.practiceId, event.matterId);
      const matter = await mattersRepo.assertActive(tx, auth.practiceId, event.matterId);
      // The key names the matter and client read before the put; an entry moved in between is refused, not mislabelled.
      if (matter.id !== target.matterId || matter.clientId !== target.clientId) throw problem(409, UPLOAD_CONFLICT);
      await attachmentsRepo.lockPracticeUploads(tx, auth.practiceId);

      if ((await attachmentsRepo.countForEvent(tx, auth.practiceId, eventId)) >= ATTACHMENT_LIMITS.perEvent) {
        throw problem(409, PROBLEM_CODES.eventTooManyFiles);
      }
      const used = await attachmentsRepo.usedBytes(tx, auth.practiceId);
      if (used + file.bytes.length > deps.quotaBytes) throw problem(413, PROBLEM_CODES.storageQuotaExceeded);

      const row = await attachmentsRepo.insert(tx, {
        id: attachmentId,
        practiceId: auth.practiceId,
        eventId,
        matterId: matter.id,
        clientId: matter.clientId,
        fileName: file.fileName,
        mimeType: file.mimeType,
        sizeBytes: file.bytes.length,
        sha256: file.sha256,
        storageKey: key,
        uploadedBy: auth.personId,
      });
      await deps.audit(tx, row);
      bodyDone = true;
      return row;
    });
  } catch (error) {
    if (bodyDone) deps.onOrphan({ attachmentId, reason: "commit-unknown", errorCode: toStorageError(error).causeCode });
    else await removeUncommitted(deps, attachmentId, key);
    throw error;
  }
}

/** Who may delete an attachment: an admin, the person who uploaded it, or the creator of its event. */
export function canDeleteAttachment(
  auth: Pick<AuthContext, "personId" | "isAdmin">,
  row: { uploadedBy: string; eventCreatedBy: string },
): boolean {
  return auth.isAdmin || row.uploadedBy === auth.personId || row.eventCreatedBy === auth.personId;
}

/** An after-commit callback that removes the objects, each on its own; a failure is reported and never thrown. */
export function removeObjects(
  store: ObjectStore,
  objects: readonly { id: string; storageKey: string }[],
  onOrphan: OrphanReporter,
): AfterCommit {
  return async () => {
    for (const object of objects) {
      try {
        await store.delete(object.storageKey);
      } catch (error) {
        onOrphan({ attachmentId: object.id, reason: "delete-failed", errorCode: toStorageError(error).causeCode });
      }
    }
  };
}

export interface DeletedAttachment {
  matterId: string;
  clientId: string;
  afterCommit: AfterCommit;
}

/**
 * Deletes one attachment row in the caller's transaction (404 outside the practice, 403 for someone who may not, 409 on
 * an archived matter) and records its audit row through `audit`; the object goes in the returned after-commit callback.
 */
export async function deleteAttachment(
  tx: Tx,
  auth: AuthContext,
  attachmentId: string,
  deps: { store: ObjectStore; onOrphan: OrphanReporter; audit: (tx: Tx, row: AttachmentRow) => Promise<void> },
): Promise<DeletedAttachment> {
  const row = await attachmentsRepo.getForPractice(tx, auth.practiceId, attachmentId);
  if (!row) throw problem(404, PROBLEM_CODES.notFound);
  const event = await eventsRepo.lockForWrite(tx, auth.practiceId, row.eventId);
  if (!event) throw problem(404, PROBLEM_CODES.notFound);
  if (!canDeleteAttachment(auth, row)) throw problem(403, PROBLEM_CODES.forbidden);
  await eventsRepo.lockMatterShared(tx, auth.practiceId, row.matterId);
  await mattersRepo.assertActive(tx, auth.practiceId, row.matterId);
  const deleted = await attachmentsRepo.deleteById(tx, auth.practiceId, attachmentId);
  if (!deleted) throw problem(404, PROBLEM_CODES.notFound);
  await deps.audit(tx, row);
  return {
    matterId: row.matterId,
    clientId: row.clientId,
    afterCommit: removeObjects(deps.store, [{ id: row.id, storageKey: deleted.storageKey }], deps.onOrphan),
  };
}

/**
 * The event-delete hook (T-15's `app.eventDeleteHooks`): reads the keys of the event's attachments inside the delete
 * transaction (the rows go with the event by cascade) and returns the callback that removes the objects after commit.
 * It writes no audit row of its own: the event's `delete` row records the entry and the files that went with it.
 */
export async function deleteForEvent(
  tx: Tx,
  eventId: string,
  deps: { store: ObjectStore; onOrphan: OrphanReporter },
): Promise<AfterCommit | void> {
  const objects = await attachmentsRepo.keysForEvent(tx, eventId);
  if (objects.length === 0) return;
  return removeObjects(deps.store, objects, deps.onOrphan);
}

/**
 * Client erasure (T-24): deletes every attachment row of the client in the caller's transaction and returns how many
 * went, with the callback that removes their objects once the transaction has committed.
 */
export async function deleteForClient(
  tx: Tx,
  practiceId: string,
  clientId: string,
  deps: { store: ObjectStore; onOrphan: OrphanReporter },
): Promise<{ count: number; afterCommit: AfterCommit }> {
  const objects = await attachmentsRepo.deleteForClient(tx, practiceId, clientId);
  return { count: objects.length, afterCommit: removeObjects(deps.store, objects, deps.onOrphan) };
}

export const attachmentsService = {
  precheckUpload,
  storeUpload,
  deleteAttachment,
  deleteForEvent,
  deleteForClient,
};
