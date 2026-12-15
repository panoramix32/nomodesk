// Integration tests of the text input rules of the client routes and the lookup, on the worker schema: a control
// character or a lone surrogate in a text field answers 400 before any database call, writes nothing, does not echo
// the value, and leaves neither the name, the e-mail nor the search text in the logs (level debug). Also the order of
// the duplicate hint beyond its candidate limit and the white space of the short name. Self-contained (src/ cannot
// import test/): its own pool on DATABASE_URL, which the integration setup points at the worker schema.
import { Writable } from "node:stream";
import { normalizeGreek } from "@nomodesk/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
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

class Recorder implements AuditRecorder {
  entries: AuditEntry[] = [];
  async record(_db: unknown, entry: AuditEntry): Promise<void> {
    this.entries.push(structuredClone(entry));
  }
}

const PERSON_HEADER = "x-test-person";
const SECRET_NAME = "Μυστικό Όνομα Ζητά";
const SECRET_EMAIL = "secret.person@example.test";
const SECRET_TEXT = "μυστικοκείμενο";
let practiceId = "";
let personId = "";
let app: FastifyInstance;
let audit: Recorder;
let logText = "";

beforeAll(async () => {
  audit = new Recorder();
  const sink = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      logText += chunk.toString();
      callback();
    },
  });
  app = await buildApp({
    config: { LOG_LEVEL: "debug" },
    logStream: sink,
    audit,
    sessionResolver: async (request: FastifyRequest) =>
      request.headers[PERSON_HEADER] === "mo" ? { personId, practiceId, isAdmin: true, authUserId: `auth-${personId}` } : null,
  });
  await app.ready();
});
afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  audit.entries = [];
  logText = "";
  await pool.query(`truncate table practices restart identity cascade`);
  practiceId = await one(`insert into practices (name) values ('Γραφείο δοκιμής') returning id`);
  personId = await one(
    `insert into people (practice_id, kind, full_name, initials, default_rate_cents, is_admin, active)
     values ($1, 'user', 'Μαρία Δοκιμή', 'ΜΔ', 10000, true, true) returning id`,
    [practiceId],
  );
});

const send = (method: "POST" | "PATCH" | "GET", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { [PERSON_HEADER]: "mo" }, ...(payload === undefined ? {} : { payload: payload as object }) });

async function clientRow(name: string, shortName: string | null = null): Promise<string> {
  return one(
    `insert into clients (practice_id, name, short_name, type, name_search, created_by)
     values ($1, $2, $3, 'legal', $4, $5) returning id`,
    [practiceId, name, shortName, normalizeGreek(name), personId],
  );
}

const TEXT_FIELDS = ["name", "shortName", "city", "contactName", "phone", "dropboxRef"] as const;
const BAD_VALUES: Array<[string, string]> = [
  ["a NUL character", "Α\u0000Β"],
  ["a tab", "Α\tΒ"],
  ["a line feed", "Α\nΒ"],
  ["a DEL character", "Α\u007fΒ"],
  ["a lone high surrogate", "Α\ud800Β"],
  ["a lone low surrogate", "Α\udc00Β"],
];

function expectClean(res: { statusCode: number; body: string }, offending: string) {
  expect(res.statusCode).toBe(400);
  expect(res.body).not.toContain(SECRET_NAME);
  expect(res.body).not.toContain(SECRET_EMAIL);
  expect(res.body).not.toContain(offending);
  expect(res.body).not.toContain(offending.replace(/[^ -￿]/g, ""));
  expect(logText).not.toContain(SECRET_NAME);
  expect(logText).not.toContain(SECRET_EMAIL);
  expect(logText).not.toContain("secret.person");
  expect(logText).not.toContain("Μυστικό");
}

describe("text fields of a create", () => {
  for (const field of TEXT_FIELDS) {
    it(`refuses a control character or a lone surrogate in ${field} with 400, writes nothing and logs no personal text`, async () => {
      for (const [label, bad] of BAD_VALUES) {
        const body: Record<string, unknown> = { name: SECRET_NAME, email: SECRET_EMAIL, [field]: bad };
        if (field === "name") body.name = `${SECRET_NAME}${bad}`;
        const res = await send("POST", "/clients", body);
        expectClean(res, bad);
        expect((res.json() as { errors?: Array<{ path: string }> }).errors?.map((e) => e.path), `${field}: ${label}`).toContain(field);
      }
      expect(await q(`select 1 from clients`)).toHaveLength(0);
      expect(audit.entries).toHaveLength(0);
    });
  }
});

describe("text fields of an edit", () => {
  for (const field of TEXT_FIELDS) {
    it(`refuses a control character or a lone surrogate in ${field} with 400 and changes nothing`, async () => {
      const id = await clientRow(SECRET_NAME);
      const before = (await q(`select * from clients where id = $1`, [id]))[0];
      for (const [label, bad] of BAD_VALUES) {
        const body: Record<string, unknown> = { email: SECRET_EMAIL, [field]: bad };
        const res = await send("PATCH", `/clients/${id}`, body);
        expectClean(res, bad);
        expect((res.json() as { errors?: Array<{ path: string }> }).errors?.map((e) => e.path), `${field}: ${label}`).toContain(field);
      }
      expect((await q(`select * from clients where id = $1`, [id]))[0]).toEqual(before);
      expect(audit.entries).toHaveLength(0);
    });
  }
});

describe("the duplicate hint and the lookup", () => {
  it("refuse a control character or a lone surrogate in the typed text with 400 and log no search text", async () => {
    await clientRow(SECRET_NAME);
    // A lone surrogate cannot travel in a query string (percent-decoding yields U+FFFD), so only the controls are sent.
    for (const [, bad] of BAD_VALUES.filter(([label]) => !label.includes("surrogate"))) {
      const text = `${SECRET_TEXT}${bad}`;
      expectClean(await send("GET", `/clients/duplicates?name=${encodeURIComponent(text)}`), text);
      expect(logText).not.toContain(SECRET_TEXT);
      expectClean(await send("GET", `/lookup?q=${encodeURIComponent(text)}`), text);
      expect(logText).not.toContain(SECRET_TEXT);
    }
    expect(audit.entries).toHaveLength(0);
  });
});

describe("the duplicate hint beyond its candidate limit", () => {
  it("shows the first three in the order of the spec, Greek before Latin, when more than fifty clients match", async () => {
    for (let n = 1; n <= 55; n += 1) await clientRow(`Dupl A${String(n).padStart(2, "0")}`);
    for (const name of ["Γάμμα dupl", "Άλφα dupl", "Βήτα dupl"]) await clientRow(name);
    const res = await send("GET", `/clients/duplicates?name=${encodeURIComponent("dupl")}`);
    expect(res.statusCode).toBe(200);
    expect((res.json() as { clients: Array<{ name: string }> }).clients.map((c) => c.name)).toEqual(["Άλφα dupl", "Βήτα dupl", "Γάμμα dupl"]);
  });
});

describe("the short name", () => {
  it("is stored with its inner white space collapsed, like the name, on create and on edit", async () => {
    const created = await send("POST", "/clients", { name: "Εταιρεία Ψ Α.Ε.", type: "legal", shortName: "  Ιατρ.   Κέντρο  " });
    expect(created.statusCode).toBe(201);
    expect((created.json() as { shortName: string }).shortName).toBe("Ιατρ. Κέντρο");
    const id = (created.json() as { id: string }).id;
    const edited = await send("PATCH", `/clients/${id}`, { shortName: "Άλλο   Όνομα" });
    expect((edited.json() as { shortName: string }).shortName).toBe("Άλλο Όνομα");
  });
});
