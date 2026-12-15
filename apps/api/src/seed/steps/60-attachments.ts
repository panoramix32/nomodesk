// The 10 uploaded files of the prototype (SPEC §9, wave 2): a small valid PDF or DOCX stored under each prototype file
// name on its event, through the configured object store (STORAGE_DRIVER: `fs` in development and tests, `s3` on the
// server). With STORAGE_DRIVER=off the step stores nothing and the seed still succeeds. Keys follow SPEC §8 (ids only).
// If a put or an insert fails, the objects this step already wrote are removed before the error goes on (the seed's
// transaction rolls the rows back).
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { loadConfig } from "../../config/env.js";
import { attachments, events } from "../../db/schema/events.js";
import { matters } from "../../db/schema/matters.js";
import { detectType, safeFileName, sha256Hex } from "../../modules/attachments/rules.js";
import { attachmentKey, createObjectStore, type ObjectStore } from "../../modules/attachments/storage/index.js";
import { idOf, type SeedStep } from "../context.js";
import { SEED_UPLOADS } from "../data/uploads.js";
import { placeholderDocx, placeholderPdf } from "../fixtures/placeholder-files.js";

async function removeWritten(store: ObjectStore, keys: readonly string[]): Promise<void> {
  for (const key of keys) await store.delete(key).catch(() => {});
}

const step: SeedStep = async (ctx) => {
  const config = loadConfig(process.env);
  if (config.STORAGE_DRIVER === "off") return;
  const store = createObjectStore(config);
  const practiceId = idOf(ctx, "practice");
  const files = { pdf: placeholderPdf(), docx: placeholderDocx() };

  const written: string[] = [];
  try {
    for (const upload of SEED_UPLOADS) {
      const eventId = idOf(ctx, upload.eventKey);
      const rows = await ctx.db
        .select({ matterId: events.matterId, clientId: matters.clientId, createdBy: events.createdBy })
        .from(events)
        .innerJoin(matters, and(eq(matters.id, events.matterId), eq(matters.practiceId, events.practiceId)))
        .where(and(eq(events.practiceId, practiceId), eq(events.id, eventId)))
        .limit(1);
      const event = rows[0];
      if (!event) throw new Error(`seed: no event recorded for "${upload.eventKey}"`);

      const bytes = upload.fileName.toLowerCase().endsWith(".docx") ? files.docx : files.pdf;
      const type = await detectType(bytes, upload.fileName);
      if (!type) throw new Error("seed: a placeholder file is not of an allowed type");
      const id = randomUUID();
      const key = attachmentKey({ practiceId, clientId: event.clientId, matterId: event.matterId, attachmentId: id });
      await store.put(key, bytes, type.mime);
      written.push(key);
      await ctx.db.insert(attachments).values({
        id,
        practiceId,
        eventId,
        matterId: event.matterId,
        clientId: event.clientId,
        fileName: safeFileName(upload.fileName, type.ext),
        mimeType: type.mime,
        sizeBytes: bytes.length,
        sha256: sha256Hex(bytes),
        storageKey: key,
        uploadedBy: event.createdBy,
      });
    }
  } catch (error) {
    await removeWritten(store, written);
    throw error;
  }
};

export default step;
