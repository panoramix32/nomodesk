// Streams the ZIP of one client export (SPEC §11.2) without holding the files in memory: the JSON documents first,
// then each stored file, fetched only when the previous entry has been written (one object stream open at a time, the
// archive's back-pressure paces the reads), then `manifest.json` as the last entry and the central directory.
//
// Failure rules:
//   - an object that is missing from the store (`not-found`) is skipped, reported by attachment id and listed in the
//     manifest's `missingAttachmentIds`; the rest of the export goes on, an `INCOMPLETE.txt` notice is written at the top
//     level and the manifest says `complete: false`;
//   - any other failure (storage unavailable, a broken stream, the client gone) destroys the archive stream. The HTTP
//     response is then cut off without its terminating chunk and the ZIP has no end-of-central-directory record, so
//     no unzip tool accepts it as complete; a finished export always ends with `manifest.json`.
//   - the archive is destroyed only with a sanitised error (a `StorageError` or `ArchiveClosed`), never the source's own.
// Nothing is logged here: the caller's callbacks receive ids and error codes only, never a key or a file name.
import { PassThrough, type Readable } from "node:stream";
import type { Archiver } from "archiver";
import { toStorageError, type ObjectStore } from "../attachments/storage/types.js";
import { INCOMPLETE_NOTICE_NAME, type ClientArchivePlan } from "./service.js";

/**
 * The stored file as the archive reads it: the same bytes, but a failure of the store stream surfaces only as a
 * `StorageError` (a fixed word and a short code), so neither the archive nor Fastify's log of a stream error after the
 * headers ever carries a provider message, a key or a path.
 */
export function sanitisedSource(body: Readable): Readable {
  const out = new PassThrough();
  body.once("error", (error: unknown) => out.destroy(toStorageError(error)));
  out.once("close", () => {
    if (!body.destroyed) body.destroy();
  });
  body.pipe(out);
  return out;
}

/** The error the archive is destroyed with: never the raw source error (see sanitisedSource). */
export function sanitisedFailure(error: unknown): Error {
  return error instanceof ArchiveClosed ? error : toStorageError(error);
}

/** The archive went away (the client disconnected or the stream was destroyed) before an entry was written. */
export class ArchiveClosed extends Error {
  constructor() {
    super("archive closed");
    this.name = "ArchiveClosed";
  }
}

export interface ArchiveReporter {
  /** An attachment whose stored object does not exist; it is left out of the archive. */
  missing(attachmentId: string): void;
  /** The export stopped; the archive stream has been destroyed. */
  failed(error: unknown, attachmentId: string | null): void;
}

/** Appends one entry and waits until the archive has processed it; rejects on an archive or source error or close. */
export function appendEntry(archive: Archiver, source: Buffer | Readable, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      archive.off("entry", onEntry);
      archive.off("error", onError);
      archive.off("close", onClose);
      if (!Buffer.isBuffer(source)) source.off("error", onError);
    };
    const onEntry = () => {
      cleanup();
      resolve();
    };
    const onError = (error: unknown) => {
      cleanup();
      if (!Buffer.isBuffer(source)) source.destroy();
      reject(error);
    };
    const onClose = () => onError(new ArchiveClosed());
    archive.once("entry", onEntry);
    archive.once("error", onError);
    archive.once("close", onClose);
    if (!Buffer.isBuffer(source)) source.once("error", onError);
    archive.append(source, { name });
  });
}

/**
 * Writes the plan into `archive` and finalises it; never throws. On failure the archive is destroyed (see above) and
 * `report.failed` is told which attachment was being written, if any.
 */
export async function writeClientArchive(
  archive: Archiver,
  plan: ClientArchivePlan,
  store: Pick<ObjectStore, "get">,
  report: ArchiveReporter,
): Promise<void> {
  let current: string | null = null;
  try {
    for (const document of plan.documents) await appendEntry(archive, Buffer.from(document.body, "utf8"), document.name);
    const missing: string[] = [];
    for (const file of plan.files) {
      current = file.attachmentId;
      let body: Readable;
      try {
        body = await store.get(file.storageKey);
      } catch (error) {
        const mapped = toStorageError(error);
        if (mapped.kind !== "not-found") throw mapped;
        missing.push(file.attachmentId);
        report.missing(file.attachmentId);
        continue;
      }
      await appendEntry(archive, sanitisedSource(body), file.path);
    }
    current = null;
    if (missing.length > 0) {
      await appendEntry(archive, Buffer.from(plan.incompleteNotice(missing.length), "utf8"), INCOMPLETE_NOTICE_NAME);
    }
    await appendEntry(archive, Buffer.from(plan.manifest(missing), "utf8"), "manifest.json");
    await archive.finalize();
  } catch (error) {
    if (!archive.destroyed) archive.destroy(sanitisedFailure(error));
    report.failed(error, current);
  }
}
