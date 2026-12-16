// Integration tests of the attachments module on the worker schema: the failure paths (store down, audit down, object
// removal failing after commit), refusals on archived matters, who may delete, isolation between practices, the quota
// and the per-event count under parallel uploads, the download headers, and logs without names or keys.
// Self-contained (src/ cannot import test/): its own pool on DATABASE_URL and its own in-memory store.
import { createHash } from "node:crypto";
import { Readable, Writable } from "node:stream";
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { Env } from "../../config/env.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import { createDb, withTransaction } from "../../db/client.js";
import type { AuthContext } from "../../lib/types.js";
import { placeholderDocx, placeholderPdf } from "../../seed/fixtures/placeholder-files.js";
import { storeUpload, type OrphanReport } from "./service.js";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
afterAll(async () => {
  await pool.end();
});

async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const { rows } = await pool.query(text, params);
  return rows as T[];
}
async function one(text: string, params: unknown[] = []): Promise<string> {
  return ((await q<{ id: string }>(text, params))[0] as { id: string }).id;
}
const countRows = async (where = "true", params: unknown[] = []) =>
  Number((await q<{ n: string }>(`select count(*)::text as n from attachments where ${where}`, params))[0]?.n ?? 0);

class Recorder implements AuditRecorder {
  entries: AuditEntry[] = [];
  failing = false;
  async record(_db: unknown, entry: AuditEntry): Promise<void> {
    if (this.failing) throw new Error("audit down");
    this.entries.push(structuredClone(entry));
  }
}

class Store {
  objects = new Map<string, Buffer>();
  putDelayMs = 0;
  failPut = false;
  failDelete = false;
  /** Puts running right now, and the most that ever ran at once. */
  putting = 0;
  maxPutting = 0;
  private started: Array<() => void> = [];
  /** Resolves once a put has started. */
  putStarted(): Promise<void> {
    return this.putting > 0 ? Promise.resolve() : new Promise((resolve) => this.started.push(resolve));
  }
  async put(key: string, body: Buffer): Promise<void> {
    if (this.failPut) throw Object.assign(new Error(`down while writing ${key}`), { code: "ECONNRESET" });
    this.putting += 1;
    this.maxPutting = Math.max(this.maxPutting, this.putting);
    for (const resolve of this.started.splice(0)) resolve();
    try {
      if (this.putDelayMs) await new Promise((resolve) => setTimeout(resolve, this.putDelayMs));
      this.objects.set(key, Buffer.from(body));
    } finally {
      this.putting -= 1;
    }
  }
  async get(key: string): Promise<Readable> {
    const body = this.objects.get(key);
    if (!body) throw Object.assign(new Error(`no object ${key}`), { code: "NoSuchKey" });
    return Readable.from([body]);
  }
  async delete(key: string): Promise<void> {
    if (this.failDelete) throw Object.assign(new Error(`cannot delete ${key}`), { code: "EACCES" });
    this.objects.delete(key);
  }
  async status(): Promise<"ok"> {
    return "ok";
  }
}

const HEADER = "x-test-person";
const BOUNDARY = "----attachmentsBuilderTest";
const SECRET_NAME = "Απόρρητο υπόμνημα πελάτη.pdf";

interface World {
  practiceId: string;
  otherPracticeId: string;
  mt: string;
  np: string;
  tl: string;
  otherMt: string;
  client: string;
  matter: string;
  archived: string;
  event: string;
  npEvent: string;
  archivedEvent: string;
}

async function person(practiceId: string, name: string, initials: string, admin = false) {
  return one(
    `insert into people (practice_id, kind, full_name, initials, email, default_rate_cents, is_admin)
     values ($1, 'user', $2, $3, $4, 10000, $5) returning id`,
    [practiceId, name, initials, `${initials.toLowerCase()}-${practiceId.slice(0, 8)}@office.example.test`, admin],
  );
}
async function matter(practiceId: string, client: string, category: string, lead: string, code: string, status = "active") {
  const [, year, seq] = /(\d{4})\/(\d+)$/.exec(code) as RegExpExecArray;
  return one(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, closed_on, created_by)
     values ($1, $2, $3, $4, $5, $6, 'Φάκελος', 'φακελος', $7, $8, '2026-10-01', $9, $8) returning id`,
    [practiceId, client, code, Number(year), Number(seq), category, status, lead, status === "archived" ? "2026-12-01" : null],
  );
}
async function eventRow(practiceId: string, matterId: string, createdBy: string) {
  return one(
    `insert into events (practice_id, matter_id, occurred_on, minutes, kind, note, author_person_id, billable, rate_cents, source, created_by)
     values ($1, $2, '2026-12-14', 0, 'note', 'σημείωση', $3, true, 0, 'composer', $3) returning id`,
    [practiceId, matterId, createdBy],
  );
}

async function buildWorld(): Promise<World> {
  await q(`truncate table practices restart identity cascade`);
  const practiceId = await one(`insert into practices (name) values ('Γραφείο Α') returning id`);
  const otherPracticeId = await one(`insert into practices (name) values ('Γραφείο Β') returning id`);
  const mt = await person(practiceId, "Μαρία Θεοδωρίδου", "ΜΘ", true);
  const np = await person(practiceId, "Νίκος Παπαδάκης", "ΝΠ");
  const tl = await person(practiceId, "Τίνα Λάμπρου", "ΤΛ");
  const otherMt = await person(otherPracticeId, "Ξένη Διαχειρίστρια", "ΞΔ", true);
  const category = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [practiceId]);
  const client = await one(
    `insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Πελάτης ΑΕ', 'legal', 'πελατης αε', $2) returning id`,
    [practiceId, mt],
  );
  const m = await matter(practiceId, client, category, mt, "Φ-2026/001");
  const archived = await matter(practiceId, client, category, mt, "Φ-2025/010", "archived");
  return {
    practiceId, otherPracticeId, mt, np, tl, otherMt, client, matter: m, archived,
    event: await eventRow(practiceId, m, mt),
    npEvent: await eventRow(practiceId, m, np),
    archivedEvent: await eventRow(practiceId, archived, mt),
  };
}

let app: FastifyInstance | null = null;
let audit: Recorder;
let store: Store;
let world: World;
let logs: string[];

async function start(config: Partial<Env> = {}, withStore = true): Promise<FastifyInstance> {
  audit = new Recorder();
  logs = [];
  const stream = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      logs.push(chunk.toString());
      callback();
    },
  });
  const people: Record<string, AuthContext> = {
    mt: { personId: world.mt, practiceId: world.practiceId, isAdmin: true, authUserId: "auth-mt" },
    np: { personId: world.np, practiceId: world.practiceId, isAdmin: false, authUserId: "auth-np" },
    tl: { personId: world.tl, practiceId: world.practiceId, isAdmin: false, authUserId: "auth-tl" },
    other: { personId: world.otherMt, practiceId: world.otherPracticeId, isAdmin: true, authUserId: "auth-other" },
  };
  app = await buildApp({
    audit,
    config: { LOG_LEVEL: "info", STORAGE_DRIVER: "fs", STORAGE_FS_DIR: "/nonexistent-never-used", ...config },
    logStream: stream,
    ...(withStore ? { storage: store } : {}),
    sessionResolver: async (request: FastifyRequest) => {
      const name = request.headers[HEADER];
      return typeof name === "string" ? (people[name] ?? null) : null;
    },
  });
  return app;
}

function multipart(name: string, bytes: Buffer, field = "file"): { payload: Buffer; headers: Record<string, string> } {
  const head = Buffer.from(
    `--${BOUNDARY}\r\nContent-Disposition: form-data; name="${field}"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
    "utf8",
  );
  return {
    payload: Buffer.concat([head, bytes, Buffer.from(`\r\n--${BOUNDARY}--\r\n`)]),
    headers: { "content-type": `multipart/form-data; boundary=${BOUNDARY}` },
  };
}

const upload = (who: string, eventId: string, name = SECRET_NAME, bytes = placeholderPdf(), field = "file") => {
  const body = multipart(name, bytes, field);
  return app!.inject({ method: "POST", url: `/events/${eventId}/attachments`, headers: { [HEADER]: who, ...body.headers }, payload: body.payload });
};
const download = (who: string | null, id: string) =>
  app!.inject({ method: "GET", url: `/attachments/${id}/download`, headers: who ? { [HEADER]: who } : {} });
const remove = (who: string, id: string) => app!.inject({ method: "DELETE", url: `/attachments/${id}`, headers: { [HEADER]: who } });

/** No log line carries a file name, an object key or a provider message. */
function expectCleanLogs(keys: string[]) {
  const text = logs.join("");
  expect(text).not.toContain(SECRET_NAME);
  expect(text).not.toContain("Απόρρητο");
  for (const key of keys) expect(text).not.toContain(key);
  expect(text).not.toMatch(/down while writing|cannot delete|no object p\//);
}

beforeEach(async () => {
  world = await buildWorld();
  store = new Store();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("uploading", () => {
  it("stores the object under an id-only key, audits upload without the name, and logs neither name nor key", async () => {
    await start();
    const res = await upload("np", world.event);
    expect(res.statusCode).toBe(201);
    const created = res.json() as { id: string; fileName: string; uploadedBy: string };
    expect(created).toMatchObject({ fileName: SECRET_NAME, uploadedBy: world.np });
    expect(res.body).not.toContain("storageKey");
    const [row] = await q<{ storage_key: string }>(`select storage_key from attachments where id = $1`, [created.id]);
    expect(row?.storage_key).toBe(`p/${world.practiceId}/c/${world.client}/m/${world.matter}/${created.id}`);
    expect(audit.entries).toEqual([
      expect.objectContaining({ action: "upload", entityType: "attachment", entityId: created.id, clientId: world.client, matterId: world.matter }),
    ]);
    expect(JSON.stringify(audit.entries)).not.toContain("Απόρρητο");
    expectCleanLogs([row?.storage_key ?? ""]);
  });

  it("removes the object again when the audit row fails, so neither row nor object remains", async () => {
    await start();
    audit.failing = true;
    const res = await upload("mt", world.event);
    expect(res.statusCode).toBe(500);
    expect(await countRows()).toBe(0);
    expect(store.objects.size).toBe(0);
    audit.failing = false;
    expect((await upload("mt", world.event)).statusCode).toBe(201);
  });

  it("answers 503 storage.unavailable when the store is down and logs no key", async () => {
    await start();
    store.failPut = true;
    const res = await upload("mt", world.event);
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe("storage.unavailable");
    expect(await countRows()).toBe(0);
    expect(audit.entries).toHaveLength(0);
    expectCleanLogs([]);
  });

  it("refuses an archived matter with 409 before storing anything, and an event of another practice with 404", async () => {
    await start();
    const archived = await upload("mt", world.archivedEvent);
    expect(archived.statusCode).toBe(409);
    expect(archived.json().code).toBe("matter.archived");
    expect((await upload("other", world.event)).statusCode).toBe(404);
    expect((await upload("mt", "99999999-9999-4999-8999-999999999999")).statusCode).toBe(404);
    expect(await countRows()).toBe(0);
    expect(store.objects.size).toBe(0);
    expect(audit.entries).toHaveLength(0);
  });

  it("refuses a body that is not multipart (415) and one without a file part or with another field (400)", async () => {
    await start();
    const json = await app!.inject({ method: "POST", url: `/events/${world.event}/attachments`, headers: { [HEADER]: "mt" }, payload: { file: "x" } });
    expect(json.statusCode).toBe(415);
    const empty = await app!.inject({
      method: "POST",
      url: `/events/${world.event}/attachments`,
      headers: { [HEADER]: "mt", "content-type": `multipart/form-data; boundary=${BOUNDARY}` },
      payload: Buffer.from(`--${BOUNDARY}--\r\n`),
    });
    expect(empty.statusCode).toBe(400);
    expect((await upload("mt", world.event, "a.pdf", placeholderPdf(), "other")).statusCode).toBe(400);
    expect(await countRows()).toBe(0);
  });

  it("answers 400 to two files in one request and to a field before the file, storing nothing", async () => {
    await start();
    const filePart = (field: string, name: string) =>
      Buffer.concat([
        Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${field}"; filename="${name}"\r\nContent-Type: application/pdf\r\n\r\n`),
        placeholderPdf(),
        Buffer.from("\r\n"),
      ]);
    const fieldPart = Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="note"\r\n\r\nκείμενο\r\n`);
    const end = Buffer.from(`--${BOUNDARY}--\r\n`);
    const send = (payload: Buffer) =>
      app!.inject({
        method: "POST",
        url: `/events/${world.event}/attachments`,
        headers: { [HEADER]: "mt", "content-type": `multipart/form-data; boundary=${BOUNDARY}` },
        payload,
      });
    for (const [what, payload] of [
      ["two files", Buffer.concat([filePart("file", "a.pdf"), filePart("file", "b.pdf"), end])],
      ["a second file under another field", Buffer.concat([filePart("file", "a.pdf"), filePart("other", "b.pdf"), end])],
      ["a field before the file", Buffer.concat([fieldPart, filePart("file", "a.pdf"), end])],
      ["a field after the file", Buffer.concat([filePart("file", "a.pdf"), fieldPart, end])],
    ] as const) {
      const res = await send(payload);
      expect(res.statusCode, what).toBe(400);
      expect(res.json().code, what).toBe("validation.failed");
    }
    expect(await countRows()).toBe(0);
    expect(store.objects.size).toBe(0);
    expect((await send(Buffer.concat([filePart("file", "a.pdf"), end]))).statusCode).toBe(201);
  });

  it("refuses a compound file unless it is named as DOC, XLS, PPT or MSG", async () => {
    await start();
    const cfb = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(1016)]);
    for (const name of ["setup.msi", "document.pdf", "χωρίς-κατάληξη"]) {
      const res = await upload("mt", world.event, name, cfb);
      expect(res.statusCode, name).toBe(415);
      expect(res.json().code, name).toBe("upload.unsupported-type");
    }
    expect(await countRows()).toBe(0);
    expect(store.objects.size).toBe(0);
    expect((await upload("mt", world.event, "παλιό.DOC", cfb)).json().mimeType).toBe("application/msword");
  });

  it("stores a PDF/HTML polyglot named a.html as a.html.pdf, and it downloads under that name", async () => {
    await start();
    const polyglot = Buffer.from("%PDF-1.4\n<html><script>alert(1)</script></html>", "latin1");
    const res = await upload("mt", world.event, "a.html", polyglot);
    expect(res.statusCode).toBe(201);
    const created = res.json() as { id: string; fileName: string; mimeType: string };
    expect(created).toMatchObject({ fileName: "a.html.pdf", mimeType: "application/pdf" });
    expect((await q<{ file_name: string }>(`select file_name from attachments where id = $1`, [created.id]))[0]?.file_name).toBe("a.html.pdf");
    const served = await download("mt", created.id);
    expect(String(served.headers["content-disposition"])).toBe(`attachment; filename="a.html.pdf"; filename*=UTF-8''a.html.pdf`);
  });

  it("keeps a name whose extension already belongs to the detected type", async () => {
    await start();
    expect((await upload("mt", world.event, "Γνωμοδότηση.PDF")).json().fileName).toBe("Γνωμοδότηση.PDF");
    expect((await upload("mt", world.event, "σύμβαση", placeholderDocx())).json().fileName).toBe("σύμβαση.docx");
  });

  it("stores a name of control characters only under a safe non-empty name", async () => {
    await start();
    const res = await upload("mt", world.event, "\u0001\u0002\u0003", placeholderDocx());
    expect(res.statusCode).toBe(201);
    expect(res.json().fileName).toBe("αρχείο.docx");
  });

  it("lets six parallel uploads to a slow store take exactly the room the quota leaves, removing the refused objects", async () => {
    const size = placeholderPdf().length;
    await start({ STORAGE_QUOTA_BYTES: size * 3 + 10 });
    store.putDelayMs = 1000;
    const events = [world.event, world.npEvent];
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => upload("mt", events[i % 2] as string, `f${i}.pdf`)));
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([201, 201, 201, 413, 413, 413]);
    expect(results.filter((r) => r.statusCode === 413).every((r) => r.json().code === "storage.quota-exceeded")).toBe(true);
    const total = Number((await q<{ t: string }>(`select coalesce(sum(size_bytes),0)::text as t from attachments`))[0]?.t);
    expect(total).toBe(size * 3);
    expect(store.objects.size).toBe(3);
  });

  it("lets twelve parallel uploads to one event on a slow store leave exactly ten objects and rows", async () => {
    await start();
    store.putDelayMs = 1000;
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => upload("mt", world.event, `f${i}.pdf`)));
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(10);
    expect(results.filter((r) => r.statusCode === 409).every((r) => r.json().code === "event.too-many-files")).toBe(true);
    expect(await countRows("event_id = $1", [world.event])).toBe(10);
    expect(store.objects.size).toBe(10);
  });
});

describe("a slow store", () => {
  it("keeps /health and a timeline read answering while ten uploads wait on the store", async () => {
    await start();
    store.putDelayMs = 1500;
    const uploads = Promise.all(
      Array.from({ length: 10 }, (_, i) => upload("mt", i % 2 === 0 ? world.event : world.npEvent, `f${i}.pdf`)),
    );
    await store.putStarted();
    for (let probe = 0; probe < 3; probe += 1) {
      const began = Date.now();
      const health = await app!.inject({ method: "GET", url: "/health" });
      const read = await app!.inject({ method: "GET", url: `/matters/${world.matter}/events`, headers: { [HEADER]: "tl" } });
      expect(health.statusCode, `probe ${probe}`).toBe(200);
      expect(health.json().db, `probe ${probe}`).toBe("ok");
      expect(read.statusCode, `probe ${probe}`).toBe(200);
      expect(Date.now() - began, `probe ${probe}`).toBeLessThan(1000);
    }
    const results = await uploads;
    expect(results.map((r) => r.statusCode)).toEqual(Array.from({ length: 10 }, () => 201));
    expect(store.objects.size).toBe(10);
  });

  it("runs at most four uploads of a practice at once and answers 429 beyond the waiting room", async () => {
    await start({ STORAGE_QUOTA_BYTES: 1024 ** 3 });
    store.putDelayMs = 1000;
    const third = await eventRow(world.practiceId, world.matter, world.mt);
    const events = [world.event, world.npEvent, third];
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) => upload("mt", events[i % 3] as string, `f${i}.pdf`)));
    expect(store.maxPutting).toBeLessThanOrEqual(4);
    const created = results.filter((r) => r.statusCode === 201).length;
    const limited = results.filter((r) => r.statusCode === 429);
    expect(limited.length).toBeGreaterThan(0);
    expect(limited.every((r) => r.json().code === "rate-limited")).toBe(true);
    expect(created + limited.length).toBe(30);
    expect(store.objects.size).toBe(created);
    expect(await countRows()).toBe(created);
  });

  it("keeps the object when the commit's outcome is unknown and removes it when the transaction surely rolled back", async () => {
    const { db, pool: ownPool } = createDb({ DATABASE_URL: process.env.DATABASE_URL });
    try {
      const auth: AuthContext = { personId: world.mt, practiceId: world.practiceId, isAdmin: true, authUserId: "auth-mt" };
      const bytes = placeholderPdf();
      const file = { bytes, fileName: "a.pdf", mimeType: "application/pdf", sha256: createHash("sha256").update(bytes).digest("hex") };
      const reports: OrphanReport[] = [];
      const deps = { db, store, quotaBytes: 1024 ** 3, audit: async () => {}, onOrphan: (r: OrphanReport) => reports.push(r) };

      const unknown = await storeUpload(
        {
          ...deps,
          transaction: async (fn) => {
            await withTransaction(db, fn);
            throw new Error("connection lost after COMMIT");
          },
        },
        auth,
        world.event,
        file,
      ).catch((e: unknown) => e);
      expect(unknown).toBeInstanceOf(Error);
      expect(await countRows()).toBe(1);
      expect(store.objects.size).toBe(1);
      expect(reports).toEqual([expect.objectContaining({ reason: "commit-unknown" })]);

      const rolledBack = await storeUpload(
        { ...deps, audit: async () => { throw new Error("audit down"); } },
        auth,
        world.event,
        file,
      ).catch((e: unknown) => e);
      expect(rolledBack).toBeInstanceOf(Error);
      expect(await countRows()).toBe(1);
      expect(store.objects.size).toBe(1);
      expect(reports).toHaveLength(1);
    } finally {
      await ownPool.end();
    }
  });
});

describe("downloading", () => {
  async function stored(name = SECRET_NAME, bytes = placeholderPdf(), mime?: string) {
    const res = await upload("mt", world.event, name, bytes);
    expect(res.statusCode).toBe(201);
    const id = (res.json() as { id: string }).id;
    if (mime) await q(`update attachments set mime_type = $1 where id = $2`, [mime, id]);
    audit.entries.length = 0;
    return { id, bytes };
  }

  it("streams the bytes as an attachment with safe headers and audits the download", async () => {
    await start();
    const { id, bytes } = await stored();
    const res = await download("tl", id);
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.equals(bytes)).toBe(true);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(String(res.headers["content-security-policy"])).toContain("sandbox");
    expect(String(res.headers["cache-control"])).toContain("no-store");
    const disposition = String(res.headers["content-disposition"]);
    expect(disposition).toMatch(/^attachment; filename="[\x20-\x7e]+"; filename\*=UTF-8''/);
    expect(audit.entries).toEqual([expect.objectContaining({ action: "download", entityType: "attachment", entityId: id, actorPersonId: world.tl })]);
    expect(createHash("sha256").update(res.rawPayload).digest("hex")).toBe(createHash("sha256").update(bytes).digest("hex"));
  });

  it("never serves a stored type off the allow-list as itself", async () => {
    await start();
    const { id } = await stored("σημείωση.txt", Buffer.from("<html><script>alert(1)</script></html>"), "text/html");
    const res = await download("mt", id);
    expect(res.headers["content-type"]).toBe("application/octet-stream");
    expect(String(res.headers["content-disposition"]).startsWith("attachment")).toBe(true);
  });

  it("serves a row stored before the name check under its type's extension", async () => {
    await start();
    const { id } = await stored("έγγραφο.pdf");
    await q(`update attachments set file_name = 'a.html' where id = $1`, [id]);
    const res = await download("mt", id);
    expect(res.statusCode).toBe(200);
    expect(String(res.headers["content-disposition"])).toContain(`filename="a.html.pdf"`);
  });

  it("sends nothing when the download cannot be audited", async () => {
    await start();
    const { id, bytes } = await stored();
    audit.failing = true;
    const res = await download("mt", id);
    expect(res.statusCode).toBe(500);
    expect(res.rawPayload.includes(bytes.subarray(0, 64))).toBe(false);
  });

  it("answers 404 to another practice and for a missing object, without an audit row", async () => {
    await start();
    const { id } = await stored();
    expect((await download("other", id)).statusCode).toBe(404);
    store.objects.clear();
    expect((await download("mt", id)).statusCode).toBe(404);
    expect(audit.entries).toHaveLength(0);
    expectCleanLogs([]);
  });
});

describe("deleting", () => {
  async function stored(who = "np", eventId = world.npEvent) {
    const res = await upload(who, eventId);
    expect(res.statusCode).toBe(201);
    audit.entries.length = 0;
    return (res.json() as { id: string }).id;
  }

  it("lets the uploader, the event's creator and an admin delete; another user gets 403 and another practice 404", async () => {
    await start();
    const first = await stored("np", world.npEvent);
    expect((await remove("tl", first)).statusCode).toBe(403);
    expect((await remove("other", first)).statusCode).toBe(404);
    expect(await countRows()).toBe(1);
    expect((await remove("np", first)).statusCode).toBe(204);
    expect((await remove("np", first)).statusCode).toBe(404);

    const second = await stored("tl", world.npEvent);
    expect((await remove("np", second)).statusCode).toBe(204);
    const third = await stored("np", world.npEvent);
    expect((await remove("mt", third)).statusCode).toBe(204);
    expect(await countRows()).toBe(0);
    expect(store.objects.size).toBe(0);
    // `stored` clears the recorder, so only the last delete is left: one row, by the admin, for that file
    expect(audit.entries).toEqual([
      expect.objectContaining({ action: "delete", entityType: "attachment", entityId: third, actorPersonId: world.mt, matterId: world.matter }),
    ]);
  });

  it("keeps row and object on an archived matter (409)", async () => {
    await start();
    const id = await stored("mt", world.event);
    await q(`update events set matter_id = $1 where id = $2`, [world.archived, world.event]);
    await q(`update attachments set matter_id = $1 where id = $2`, [world.archived, id]);
    const res = await remove("mt", id);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("matter.archived");
    expect(await countRows()).toBe(1);
    expect(store.objects.size).toBe(1);
  });

  it("deletes the row and answers 204 when the object cannot be removed after commit, logging the id only", async () => {
    await start();
    const id = await stored();
    const [row] = await q<{ storage_key: string }>(`select storage_key from attachments where id = $1`, [id]);
    store.failDelete = true;
    const res = await remove("np", id);
    expect(res.statusCode).toBe(204);
    expect(await countRows()).toBe(0);
    expect(store.objects.size).toBe(1);
    const orphanLine = logs.find((line) => line.includes("left without its row")) ?? "";
    expect(orphanLine).toContain(id);
    expectCleanLogs([row?.storage_key ?? ""]);
  });

  it("removes nothing when the audit row fails", async () => {
    await start();
    const id = await stored();
    audit.failing = true;
    expect((await remove("np", id)).statusCode).toBe(500);
    expect(await countRows()).toBe(1);
    expect(store.objects.size).toBe(1);
  });

  it("removes an event's objects after its delete has committed, and still answers 204 when that removal fails", async () => {
    await start();
    await stored("mt", world.event);
    await stored("mt", world.event);
    expect(store.objects.size).toBe(2);
    expect((await app!.inject({ method: "DELETE", url: `/events/${world.event}`, headers: { [HEADER]: "mt" } })).statusCode).toBe(204);
    expect(store.objects.size).toBe(0);

    await stored("np", world.npEvent);
    store.failDelete = true;
    expect((await app!.inject({ method: "DELETE", url: `/events/${world.npEvent}`, headers: { [HEADER]: "np" } })).statusCode).toBe(204);
    expect(await countRows()).toBe(0);
    expect(store.objects.size).toBe(1);
    expectCleanLogs([...store.objects.keys()]);
  });

  it("keeps the objects when the event delete is rolled back", async () => {
    await start();
    await stored("mt", world.event);
    audit.failing = true;
    expect((await app!.inject({ method: "DELETE", url: `/events/${world.event}`, headers: { [HEADER]: "mt" } })).statusCode).toBe(500);
    expect(await countRows()).toBe(1);
    expect(store.objects.size).toBe(1);
  });
});

describe("storage switched off", () => {
  it("answers 503 to upload and delete and to a download, and health reports off", async () => {
    await start({ STORAGE_DRIVER: "off" }, false);
    const fileId = await one(
      `insert into attachments (practice_id, event_id, matter_id, client_id, file_name, mime_type, size_bytes, sha256, storage_key, uploaded_by)
       values ($1, $2, $3, $4, 'a.pdf', 'application/pdf', 1, repeat('a', 64), $5, $6) returning id`,
      [world.practiceId, world.event, world.matter, world.client, `p/${world.practiceId}/c/${world.client}/m/${world.matter}/${world.event}`, world.mt],
    );
    expect((await upload("mt", world.event)).statusCode).toBe(503);
    expect((await download("mt", fileId)).statusCode).toBe(503);
    expect((await remove("mt", fileId)).statusCode).toBe(503);
    expect(await countRows()).toBe(1);
    const health = await app!.inject({ method: "GET", url: "/health" });
    expect(health.json().storage).toBe("off");
  });
});
