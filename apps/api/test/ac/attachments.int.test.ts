// Wave 2 acceptance tests of file attachments (SPEC §8, ADR-7): upload limits, content decided from the bytes, safe names
// and keys, quota, the ten-file limit, download with a session, deletion and storage switched off. The object store is an
// in-memory double handed to the app, so what was stored and what was removed is read directly.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { TestApp } from "../helpers/index.js";
import { count, createMatterWorld, sql } from "../helpers/ac/office.js";
import {
  compoundFileBytes, docxBytes, emlBytes, exeBytes, htmlBytes, jpegBytes, MIB, multipartUpload, pdfBytes, pngBytes, sha256Hex,
  svgBytes, xlsxBytes, zipArchiveBytes,
} from "../helpers/ac/files.js";
import { MemoryStore } from "../helpers/ac/store.js";
import {
  body, call, eventWorld, insertAttachmentRow, insertEventRow, officeWorld, postMultipart, problemOf, type OfficeWorld,
} from "../helpers/ac/wave2.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

interface AttachmentBody {
  id: string;
  eventId: string;
  matterId: string;
  clientId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  uploadedBy: string;
}

interface Fixture {
  world: OfficeWorld;
  store: MemoryStore;
  eventId: string;
  matterId: string;
  clientId: string;
  practiceId: string;
}

/** An office with one event on an active matter and an in-memory object store behind the app. */
async function setup(config: Record<string, unknown> = {}): Promise<Fixture> {
  const store = new MemoryStore();
  const world = await officeWorld({
    storage: store,
    config: { STORAGE_DRIVER: "fs", STORAGE_FS_DIR: mkdtempSync(join(tmpdir(), "nomodesk-w2-")), ...config } as never,
  });
  app = world.app;
  const event = await eventWorld(world.office);
  return { world, store, eventId: event.eventId, matterId: event.matterId, clientId: event.clientId, practiceId: world.office.practiceId };
}

const upload = (fx: Fixture, eventId: string, name: string, bytes: Buffer, type = "application/octet-stream", who = "mt") =>
  postMultipart(fx.world.app, who, `/events/${eventId}/attachments`, multipartUpload({ name, bytes, type }));

const rows = () => count("attachments");

describe("AC-FILE-1: uploading a document", () => {
  it("AC-FILE-1: a 1 MB PDF named Γνωμοδότηση 14-12.pdf is stored with its name, type, size and SHA-256, and the object is byte-identical", async () => {
    const fx = await setup();
    const bytes = pdfBytes(MIB, "gnomodotisi");

    const res = await upload(fx, fx.eventId, "Γνωμοδότηση 14-12.pdf", bytes, "application/pdf");
    expect(res.statusCode).toBe(201);
    const created = body<AttachmentBody>(res);
    expect(created).toMatchObject({
      eventId: fx.eventId, matterId: fx.matterId, clientId: fx.clientId, fileName: "Γνωμοδότηση 14-12.pdf",
      mimeType: "application/pdf", sizeBytes: bytes.length, sha256: sha256Hex(bytes), uploadedBy: fx.world.mt.id,
    });

    const stored = await sql<{ file_name: string; mime_type: string; size_bytes: string; sha256: string; storage_key: string }>(
      `select file_name, mime_type, size_bytes, sha256, storage_key from attachments where id = $1`, [created.id],
    );
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ file_name: "Γνωμοδότηση 14-12.pdf", mime_type: "application/pdf", sha256: sha256Hex(bytes) });
    expect(Number(stored[0]?.size_bytes)).toBe(bytes.length);
    const object = fx.store.objects.get(stored[0]?.storage_key ?? "");
    expect(object?.body.equals(bytes)).toBe(true);
    expect(fx.store.objects.size).toBe(1);
  });

  it("AC-FILE-1: when the store fails nothing is left, and an event of another practice answers 404 where an own event answers 201", async () => {
    const fx = await setup();
    const bytes = pdfBytes(4096, "fail");

    fx.store.putFailure = new Error("store down (test)");
    const failed = await upload(fx, fx.eventId, "αρχείο.pdf", bytes, "application/pdf");
    expect(failed.statusCode).toBeGreaterThanOrEqual(500);
    expect(await rows()).toBe(0);
    expect(fx.store.objects.size).toBe(0);
    fx.store.putFailure = null;

    const own = await upload(fx, fx.eventId, "αρχείο.pdf", bytes, "application/pdf");
    expect(own.statusCode).toBe(201);

    const foreignWorld = await createMatterWorld(fx.world.other, "Φ-2026/001");
    const foreignEvent = await insertEventRow(fx.world.other.practiceId, { matterId: foreignWorld.matterId, authorId: fx.world.other.mt.id });
    const foreign = await upload(fx, foreignEvent, "αρχείο.pdf", bytes, "application/pdf");
    expect(foreign.statusCode).toBe(404);
    expect(await rows()).toBe(1);
    expect(fx.store.objects.size).toBe(1);
  });
});

describe("AC-FILE-2: the size limit", () => {
  it("AC-FILE-2: a PDF of 20 MB + 1 byte answers 413 upload.too-large and leaves neither a row nor an object", async () => {
    const fx = await setup();
    const res = await upload(fx, fx.eventId, "μεγάλο.pdf", pdfBytes(20 * MIB + 1, "too-big"), "application/pdf");
    expect(res.statusCode).toBe(413);
    expect(problemOf(res).code).toBe("upload.too-large");
    expect(await rows()).toBe(0);
    expect(fx.store.objects.size).toBe(0);
  });

  it("AC-FILE-2: with the limit at 100000 bytes a file of exactly that size is accepted and one byte more is refused", async () => {
    const fx = await setup({ UPLOAD_MAX_BYTES: 100_000 });
    const exact = await upload(fx, fx.eventId, "οριακό.pdf", pdfBytes(100_000, "edge"), "application/pdf");
    expect(exact.statusCode).toBe(201);
    const over = await upload(fx, fx.eventId, "υπέρβαση.pdf", pdfBytes(100_001, "edge-over"), "application/pdf");
    expect(over.statusCode).toBe(413);
    expect(problemOf(over).code).toBe("upload.too-large");
    expect(await rows()).toBe(1);
    expect(fx.store.objects.size).toBe(1);
  });
});

describe("AC-FILE-3: the type is decided from the bytes", () => {
  const refused: Array<[string, () => Buffer]> = [
    ["a ZIP archive", zipArchiveBytes],
    ["an HTML file", htmlBytes],
    ["a Windows executable", exeBytes],
    ["an SVG image", svgBytes],
  ];

  it("AC-FILE-3: a ZIP archive, an HTML file, an executable and an SVG named document.pdf each answer 415 and store nothing", async () => {
    const fx = await setup();
    for (const [what, make] of refused) {
      const res = await upload(fx, fx.eventId, "document.pdf", make(), "application/pdf");
      expect(res.statusCode, what).toBe(415);
      expect(problemOf(res).code, what).toBe("upload.unsupported-type");
    }
    expect(await rows()).toBe(0);
    expect(fx.store.objects.size).toBe(0);
  });

  it("AC-FILE-3: a real PDF, DOCX, XLSX, JPEG, PNG, legacy DOC and a UTF-8 .eml are each accepted, stored with the type of their bytes", async () => {
    const fx = await setup();
    const accepted: Array<{ name: string; bytes: Buffer; mime?: string }> = [
      { name: "γνωμοδότηση.pdf", bytes: pdfBytes(4096, "ok"), mime: "application/pdf" },
      { name: "σύμβαση.docx", bytes: docxBytes(), mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
      { name: "πίνακας.xlsx", bytes: xlsxBytes(), mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
      { name: "φωτογραφία.jpg", bytes: jpegBytes(), mime: "image/jpeg" },
      { name: "σάρωση.png", bytes: pngBytes(), mime: "image/png" },
      { name: "παλιό.doc", bytes: compoundFileBytes() },
      { name: "μήνυμα.eml", bytes: emlBytes() },
    ];
    for (const file of accepted) {
      const res = await upload(fx, fx.eventId, file.name, file.bytes, "application/octet-stream");
      expect(res.statusCode, file.name).toBe(201);
      if (file.mime) expect(body<AttachmentBody>(res).mimeType, file.name).toBe(file.mime);
    }
    expect(await rows()).toBe(accepted.length);
    expect(fx.store.objects.size).toBe(accepted.length);
  });

  it("AC-FILE-3: plain text is accepted only as .txt or .eml and only as UTF-8 without NUL bytes", async () => {
    const fx = await setup();
    const text = Buffer.from("Απλό κείμενο σημείωσης.\n", "utf8");
    const withNul = Buffer.concat([text, Buffer.from([0]), text]);
    const invalidUtf8 = Buffer.concat([text, Buffer.from([0xff, 0xfe, 0xfd])]);

    expect((await upload(fx, fx.eventId, "σημείωση.txt", text, "text/plain")).statusCode).toBe(201);
    expect((await upload(fx, fx.eventId, "σημείωση.csv", text, "text/csv")).statusCode).toBe(415);
    expect((await upload(fx, fx.eventId, "σημείωση.txt", withNul, "text/plain")).statusCode).toBe(415);
    expect((await upload(fx, fx.eventId, "σημείωση.eml", invalidUtf8, "message/rfc822")).statusCode).toBe(415);
    expect(await rows()).toBe(1);
    expect(fx.store.objects.size).toBe(1);
  });
});

describe("AC-FILE-4: names and keys", () => {
  it("AC-FILE-4: a PNG named ../../etc/σημείωμα.pdf is stored as image/png, without a path separator in its name, under a key made only of ids", async () => {
    const fx = await setup();
    const res = await upload(fx, fx.eventId, "../../etc/σημείωμα.pdf", pngBytes(), "application/pdf");
    expect(res.statusCode).toBe(201);
    const created = body<AttachmentBody>(res);
    expect(created.mimeType).toBe("image/png");
    expect(created.fileName.length).toBeGreaterThan(0);
    expect(created.fileName).not.toMatch(/[\\/]/);
    expect(created.fileName).not.toContain("..");

    const stored = await sql<{ file_name: string; mime_type: string; storage_key: string }>(
      `select file_name, mime_type, storage_key from attachments where id = $1`, [created.id],
    );
    expect(stored[0]?.mime_type).toBe("image/png");
    expect(stored[0]?.file_name).not.toMatch(/[\\/]/);
    expect(stored[0]?.storage_key).toBe(`p/${fx.practiceId}/c/${fx.clientId}/m/${fx.matterId}/${created.id}`);
    expect(fx.store.keys()).toEqual([stored[0]?.storage_key]);
  });

  it("AC-FILE-4: a name of 300 characters is shortened to at most 255 and the file is still stored", async () => {
    const fx = await setup();
    const name = `${"α".repeat(296)}.pdf`;
    const res = await upload(fx, fx.eventId, name, pdfBytes(2048, "long-name"), "application/pdf");
    expect(res.statusCode).toBe(201);
    const stored = body<AttachmentBody>(res).fileName;
    expect(stored.length).toBeGreaterThan(0);
    expect(stored.length).toBeLessThanOrEqual(255);
  });
});

describe("AC-FILE-5: the practice's storage quota", () => {
  it("AC-FILE-5: with a quota of 3 MB and 2.5 MB stored a 1 MB file answers 413 storage.quota-exceeded and stores nothing; a smaller file still fits", async () => {
    const fx = await setup({ STORAGE_QUOTA_BYTES: 3 * MIB });
    await insertAttachmentRow({
      practiceId: fx.practiceId, eventId: fx.eventId, matterId: fx.matterId, clientId: fx.clientId, uploadedBy: fx.world.mt.id, sizeBytes: 2.5 * MIB,
    });

    const res = await upload(fx, fx.eventId, "ένα-mb.pdf", pdfBytes(MIB, "quota"), "application/pdf");
    expect(res.statusCode).toBe(413);
    expect(problemOf(res).code).toBe("storage.quota-exceeded");
    expect(await rows()).toBe(1);
    expect(fx.store.objects.size).toBe(0);

    const small = await upload(fx, fx.eventId, "μικρό.pdf", pdfBytes(MIB / 4, "quota-small"), "application/pdf");
    expect(small.statusCode).toBe(201);
    expect(await rows()).toBe(2);
  });

  it("AC-FILE-5: two simultaneous 1 MB uploads when room is left for one end with exactly one stored", async () => {
    const fx = await setup({ STORAGE_QUOTA_BYTES: 3 * MIB });
    fx.store.putDelayMs = 40;
    await insertAttachmentRow({
      practiceId: fx.practiceId, eventId: fx.eventId, matterId: fx.matterId, clientId: fx.clientId, uploadedBy: fx.world.mt.id, sizeBytes: 1.5 * MIB,
    });

    const results = await Promise.all([
      upload(fx, fx.eventId, "πρώτο.pdf", pdfBytes(MIB, "race-a"), "application/pdf"),
      upload(fx, fx.eventId, "δεύτερο.pdf", pdfBytes(MIB, "race-b"), "application/pdf"),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 413]);
    const used = await sql<{ total: string }>(`select coalesce(sum(size_bytes), 0)::text as total from attachments where practice_id = $1`, [fx.practiceId]);
    expect(Number(used[0]?.total)).toBeLessThanOrEqual(3 * MIB);
    expect(fx.store.objects.size).toBe(1);
  });
});

describe("AC-FILE-6: ten files to an event", () => {
  const fill = async (fx: Fixture, n: number) => {
    for (let i = 0; i < n; i++) {
      await insertAttachmentRow({
        practiceId: fx.practiceId, eventId: fx.eventId, matterId: fx.matterId, clientId: fx.clientId, uploadedBy: fx.world.mt.id,
        fileName: `αρχείο-${i + 1}.pdf`, sizeBytes: 1000,
      });
    }
  };

  it("AC-FILE-6: the 11th file answers 409 event.too-many-files while the 10th was accepted", async () => {
    const fx = await setup();
    await fill(fx, 9);
    const tenth = await upload(fx, fx.eventId, "δέκατο.pdf", pdfBytes(2048, "tenth"), "application/pdf");
    expect(tenth.statusCode).toBe(201);
    const eleventh = await upload(fx, fx.eventId, "ενδέκατο.pdf", pdfBytes(2048, "eleventh"), "application/pdf");
    expect(eleventh.statusCode).toBe(409);
    expect(problemOf(eleventh).code).toBe("event.too-many-files");
    expect(await count("attachments", "event_id = $1", [fx.eventId])).toBe(10);
    expect(fx.store.objects.size).toBe(1);
  });

  it("AC-FILE-6: three simultaneous uploads to an event with nine files leave exactly ten", async () => {
    const fx = await setup();
    fx.store.putDelayMs = 40;
    await fill(fx, 9);
    const results = await Promise.all(
      [1, 2, 3].map((n) => upload(fx, fx.eventId, `ταυτόχρονο-${n}.pdf`, pdfBytes(2048, `parallel-${n}`), "application/pdf")),
    );
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409, 409]);
    expect(await count("attachments", "event_id = $1", [fx.eventId])).toBe(10);
    expect(fx.store.objects.size).toBe(1);
  });
});

describe("AC-FILE-7: downloading", () => {
  const name = "Έκθεση επίδοσης.pdf";

  async function stored(fx: Fixture) {
    const bytes = pdfBytes(8192, "download");
    const file = await insertAttachmentRow({
      practiceId: fx.practiceId, eventId: fx.eventId, matterId: fx.matterId, clientId: fx.clientId, uploadedBy: fx.world.mt.id,
      fileName: name, mimeType: "application/pdf", bytes, store: fx.store,
    });
    return { bytes, file };
  }

  it("AC-FILE-7: with a session the exact bytes come back as an attachment named in filename*, with nosniff, and one audit row download", async () => {
    const fx = await setup();
    const { bytes, file } = await stored(fx);
    const audit = fx.world.app.recordedAudit!;
    audit.clear();

    const res = await call(fx.world.app, "np", "GET", `/attachments/${file.id}/download`);
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.equals(bytes)).toBe(true);
    expect(String(res.headers["content-type"])).toContain("application/pdf");
    const disposition = String(res.headers["content-disposition"]);
    expect(disposition.startsWith("attachment")).toBe(true);
    const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
    expect(encoded).toBeDefined();
    expect(decodeURIComponent(encoded ?? "")).toBe(name);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");

    const downloads = audit.byAction("download");
    expect(downloads).toHaveLength(1);
    expect(downloads[0]).toMatchObject({ entityType: "attachment", entityId: file.id, actorPersonId: fx.world.np.id });
  });

  it("AC-FILE-7: without a session the answer is 401, no bytes are sent and no download is audited", async () => {
    const fx = await setup();
    const { file } = await stored(fx);
    const audit = fx.world.app.recordedAudit!;
    expect((await call(fx.world.app, "mt", "GET", `/attachments/${file.id}/download`)).statusCode).toBe(200);
    audit.clear();

    const res = await call(fx.world.app, null, "GET", `/attachments/${file.id}/download`);
    expect(res.statusCode).toBe(401);
    expect(res.rawPayload.length).toBeLessThan(2000);
    expect(audit.byAction("download")).toHaveLength(0);
  });

  it("AC-FILE-7: a file of another practice answers 404 to the other practice's user while its owner gets the bytes", async () => {
    const fx = await setup();
    const { file } = await stored(fx);
    expect((await call(fx.world.app, "mt", "GET", `/attachments/${file.id}/download`)).statusCode).toBe(200);
    const audit = fx.world.app.recordedAudit!;
    audit.clear();
    const foreign = await call(fx.world.app, "otherMt", "GET", `/attachments/${file.id}/download`);
    expect(foreign.statusCode).toBe(404);
    expect(audit.byAction("download")).toHaveLength(0);
  });
});

describe("AC-FILE-8: deleting", () => {
  async function twoFiles(fx: Fixture) {
    const make = (n: number) =>
      insertAttachmentRow({
        practiceId: fx.practiceId, eventId: fx.eventId, matterId: fx.matterId, clientId: fx.clientId, uploadedBy: fx.world.mt.id,
        fileName: `αρχείο-${n}.pdf`, bytes: pdfBytes(2048, `del-${n}`), store: fx.store,
      });
    return [await make(1), await make(2)] as const;
  }

  it("AC-FILE-8: deleting one of two attachments leaves one row and one object, the other file's", async () => {
    const fx = await setup();
    const [first, second] = await twoFiles(fx);
    expect(fx.store.objects.size).toBe(2);

    const res = await call(fx.world.app, "mt", "DELETE", `/attachments/${first.id}`);
    expect(res.statusCode).toBe(204);
    expect(await count("attachments", "event_id = $1", [fx.eventId])).toBe(1);
    expect(await count("attachments", "id = $1", [second.id])).toBe(1);
    expect(fx.store.keys()).toEqual([second.key]);
  });

  it("AC-FILE-8: deleting the event removes both rows and both objects", async () => {
    const fx = await setup();
    await twoFiles(fx);
    expect(fx.store.objects.size).toBe(2);

    const res = await call(fx.world.app, "mt", "DELETE", `/events/${fx.eventId}`);
    expect(res.statusCode).toBe(204);
    expect(await count("attachments", "event_id = $1", [fx.eventId])).toBe(0);
    expect(fx.store.objects.size).toBe(0);
  });
});

describe("AC-FILE-10: storage switched off", () => {
  async function offApp() {
    const world = await officeWorld({ config: { STORAGE_DRIVER: "off" } });
    app = world.app;
    const event = await eventWorld(world.office);
    return { world, ...event };
  }

  it("AC-FILE-10: GET /health answers 200 with storage off", async () => {
    const { world } = await offApp();
    const res = await call(world.app, null, "GET", "/health");
    expect(res.statusCode).toBe(200);
    expect(body<{ storage?: string }>(res).storage).toBe("off");
  });

  it("AC-FILE-10: an upload answers 503 storage.unavailable and stores no row", async () => {
    const { world, eventId } = await offApp();
    const res = await postMultipart(world.app, "mt", `/events/${eventId}/attachments`, multipartUpload({ name: "αρχείο.pdf", bytes: pdfBytes(2048, "off"), type: "application/pdf" }));
    expect(res.statusCode).toBe(503);
    expect(problemOf(res).code).toBe("storage.unavailable");
    expect(await rows()).toBe(0);
  });

  it("AC-FILE-10: a store that reports an error makes the health answer degraded with 503 and storage error", async () => {
    const fx = await setup();
    expect(body<{ storage?: string }>(await call(fx.world.app, null, "GET", "/health")).storage).toBe("ok");
    fx.store.state = "error";
    const res = await call(fx.world.app, null, "GET", "/health");
    expect(res.statusCode).toBe(503);
    expect(body<{ status: string; storage?: string }>(res)).toMatchObject({ status: "degraded", storage: "error" });
  });
});
