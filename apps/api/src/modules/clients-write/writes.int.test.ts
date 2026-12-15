// Integration tests of the client writes and the duplicate hint on the worker schema, fixtures in SQL: parallel creates
// (the hint never blocks, so every request is its own row and its own audit row), parallel edits of one client, an edit
// that changes nothing, the audit row in the transaction of the write, the search column on every name change, the short
// name, 404 across practices, strict bodies, wildcards in the hint and its scope. Self-contained (src/ cannot import
// test/): its own pool on DATABASE_URL, which the integration setup points at the worker schema.
import { ClientDuplicatesResponse, ClientSchema, normalizeGreek } from "@nomodesk/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";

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

class Recorder implements AuditRecorder {
  entries: AuditEntry[] = [];
  failing = false;
  async record(_db: unknown, entry: AuditEntry): Promise<void> {
    if (this.failing) throw new Error("audit insert failed (builder test)");
    this.entries.push(structuredClone(entry));
  }
}

const PERSON_HEADER = "x-test-person";
const TAX_ID = "123456789";
let practiceId = "";
let otherPracticeId = "";
let personId = "";
let otherPersonId = "";
let app: FastifyInstance;
let audit: Recorder;

beforeAll(async () => {
  audit = new Recorder();
  app = await buildApp({
    config: { LOG_LEVEL: "silent" },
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
  audit.failing = false;
  await pool.query(`truncate table practices restart identity cascade`);
  practiceId = await one(`insert into practices (name) values ('Γραφείο δοκιμής') returning id`);
  otherPracticeId = await one(`insert into practices (name) values ('Άλλο γραφείο') returning id`);
  personId = await one(
    `insert into people (practice_id, kind, full_name, initials, default_rate_cents, is_admin, active)
     values ($1, 'user', 'Μαρία Δοκιμή', 'ΜΔ', 10000, true, true) returning id`,
    [practiceId],
  );
  otherPersonId = await one(
    `insert into people (practice_id, kind, full_name, initials, default_rate_cents, is_admin, active)
     values ($1, 'user', 'Ξένος Δικηγόρος', 'ΞΔ', 10000, true, true) returning id`,
    [otherPracticeId],
  );
});

async function clientRow(practice: string, name: string, shortName: string | null = null): Promise<string> {
  return one(
    `insert into clients (practice_id, name, short_name, type, name_search, created_by)
     values ($1, $2, $3, 'legal', $4, $5) returning id`,
    [practice, name, shortName, normalizeGreek(name), practice === practiceId ? personId : otherPersonId],
  );
}

const send = (method: "POST" | "PATCH" | "GET", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { [PERSON_HEADER]: "mo" }, ...(payload === undefined ? {} : { payload: payload as object }) });

describe("creating a client", () => {
  it("stores the search column, the derived short name, the creator and the business year, and audits field names", async () => {
    const res = await send("POST", "/clients", { name: "Ελπίδα Νικολαΐδου", phone: "2310 000 111" });
    expect(res.statusCode).toBe(201);
    const created = ClientSchema.parse(res.json());
    expect(created).toMatchObject({ name: "Ελπίδα Νικολαΐδου", type: "natural", shortName: "Νικολαΐδου", clientSince: 2026, phone: "2310 000 111" });
    const stored = (await q<{ name_search: string; created_by: string; practice_id: string }>(`select name_search, created_by, practice_id from clients where id = $1`, [created.id]))[0];
    expect(stored).toEqual({ name_search: "ελπιδα νικολαιδου", created_by: personId, practice_id: practiceId });
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({ action: "create", entityType: "client", entityId: created.id, clientId: created.id });
    expect(audit.entries[0]?.meta).toEqual({ fields: ["name", "shortName", "type", "phone", "clientSince"] });
    expect(JSON.stringify(audit.entries[0])).not.toContain("Νικολαΐδου");
  });

  it("derives the first word for a company, lets the request name its own short name, and trims the name", async () => {
    const company = ClientSchema.parse((await send("POST", "/clients", { name: "  Ελαιουργική   Χαλκιδικής Α.Ε. ", type: "legal" })).json());
    expect(company).toMatchObject({ name: "Ελαιουργική Χαλκιδικής Α.Ε.", shortName: "Ελαιουργική" });
    const named = ClientSchema.parse((await send("POST", "/clients", { name: "Ελαιουργική Χαλκιδικής Α.Ε.", type: "legal", shortName: "ΕΛΧ" })).json());
    expect(named.shortName).toBe("ΕΛΧ");
  });

  it("answers 400 for an unknown key, an ΑΦΜ of 8 digits and an empty name, and stores nothing", async () => {
    expect((await send("POST", "/clients", { name: "Α", rating: 5 })).statusCode).toBe(400);
    expect((await send("POST", "/clients", { name: "Α", taxId: "12345678" })).statusCode).toBe(400);
    expect((await send("POST", "/clients", { name: "   " })).statusCode).toBe(400);
    expect(await q(`select 1 from clients`)).toHaveLength(0);
    expect(audit.entries).toHaveLength(0);
  });

  it("keeps every one of parallel creates with the same ΑΦΜ and name: the hint never blocks, each is a row and an audit row", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () => send("POST", "/clients", { name: "Παράλληλος Πελάτης", taxId: TAX_ID })),
    );
    expect(results.map((r) => r.statusCode)).toEqual(Array(8).fill(201));
    const ids = results.map((r) => ClientSchema.parse(r.json()).id);
    expect(new Set(ids).size).toBe(8);
    expect(await q(`select 1 from clients where tax_id = $1`, [TAX_ID])).toHaveLength(8);
    expect(audit.entries.filter((e) => e.action === "create")).toHaveLength(8);
  });

  it("leaves no client behind when the audit row cannot be written", async () => {
    audit.failing = true;
    const res = await send("POST", "/clients", { name: "Δεν θα μείνει" });
    expect(res.statusCode).toBe(500);
    expect(await q(`select 1 from clients`)).toHaveLength(0);
  });
});

describe("editing a client", () => {
  it("rewrites the search column on every name change and audits only the field names that changed", async () => {
    const id = await clientRow(practiceId, "Παλιό Όνομα Α.Ε.", "Παλιό");
    const res = await send("PATCH", `/clients/${id}`, { name: "ΝΕΟ ΌΝΟΜΑ Α.Ε.", city: "Βέροια" });
    expect(res.statusCode).toBe(200);
    expect(ClientSchema.parse(res.json())).toMatchObject({ name: "ΝΕΟ ΌΝΟΜΑ Α.Ε.", city: "Βέροια", shortName: "Παλιό" });
    expect((await q<{ name_search: string }>(`select name_search from clients where id = $1`, [id]))[0]?.name_search).toBe("νεο ονομα α.ε.");
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({ action: "update", entityType: "client", entityId: id, clientId: id });
    expect(audit.entries[0]?.meta).toEqual({ fields: ["name", "city"] });
  });

  it("clears a field with null and refuses an unknown key without changing anything", async () => {
    const id = await clientRow(practiceId, "Πελάτης Δ");
    await send("PATCH", `/clients/${id}`, { phone: "2310 555 555" });
    expect((await send("PATCH", `/clients/${id}`, { phone: null })).statusCode).toBe(200);
    expect((await q<{ phone: string | null }>(`select phone from clients where id = $1`, [id]))[0]?.phone).toBeNull();
    audit.entries = [];
    expect((await send("PATCH", `/clients/${id}`, { city: "Λάρισα", rating: 5 })).statusCode).toBe(400);
    expect((await q<{ city: string | null }>(`select city from clients where id = $1`, [id]))[0]?.city).toBeNull();
    expect(audit.entries).toHaveLength(0);
  });

  it("writes nothing and records nothing when the edit changes nothing", async () => {
    const id = await clientRow(practiceId, "Πελάτης Ε");
    await send("PATCH", `/clients/${id}`, { phone: "2310 777 777" });
    audit.entries = [];
    const before = (await q<{ updated_at: Date }>(`select updated_at from clients where id = $1`, [id]))[0]?.updated_at;
    const res = await send("PATCH", `/clients/${id}`, { phone: "2310 777 777", city: " " });
    expect(res.statusCode).toBe(200);
    expect(audit.entries).toHaveLength(0);
    expect((await q<{ updated_at: Date }>(`select updated_at from clients where id = $1`, [id]))[0]?.updated_at).toEqual(before);
  });

  it("applies parallel edits of different fields of one client, each audited with its own field", async () => {
    const id = await clientRow(practiceId, "Πελάτης Ζ");
    const results = await Promise.all([
      send("PATCH", `/clients/${id}`, { phone: "2310 111 111" }),
      send("PATCH", `/clients/${id}`, { city: "Κατερίνη" }),
      send("PATCH", `/clients/${id}`, { contactName: "Κος Παπάς" }),
    ]);
    expect(results.map((r) => r.statusCode)).toEqual([200, 200, 200]);
    expect((await q(`select phone, city, contact_name from clients where id = $1`, [id]))[0]).toEqual({
      phone: "2310 111 111",
      city: "Κατερίνη",
      contact_name: "Κος Παπάς",
    });
    expect(audit.entries.map((e) => (e.meta?.fields as string[]).join()).sort()).toEqual(["city", "contactName", "phone"]);
  });

  it("answers 404 for an unknown client and for one of another practice, and leaves the other practice's row alone", async () => {
    const foreign = await clientRow(otherPracticeId, "Ξένος Πελάτης");
    const own = await clientRow(practiceId, "Δικός Πελάτης");
    expect((await send("PATCH", `/clients/${foreign}`, { phone: "1" })).statusCode).toBe(404);
    expect((await send("PATCH", `/clients/99999999-9999-4999-8999-999999999999`, { phone: "1" })).statusCode).toBe(404);
    expect((await q<{ phone: string | null }>(`select phone from clients where id = $1`, [foreign]))[0]?.phone).toBeNull();
    expect((await send("PATCH", `/clients/${own}`, { phone: "1" })).statusCode).toBe(200);
    expect(audit.entries).toHaveLength(1);
  });

  it("rolls the edit back when the audit row cannot be written", async () => {
    const id = await clientRow(practiceId, "Πελάτης Η");
    audit.failing = true;
    expect((await send("PATCH", `/clients/${id}`, { phone: "2310 888 888", name: "Άλλο Όνομα" })).statusCode).toBe(500);
    expect((await q(`select phone, name, name_search from clients where id = $1`, [id]))[0]).toEqual({
      phone: null,
      name: "Πελάτης Η",
      name_search: "πελατησ η",
    });
  });
});

describe("the duplicate hint", () => {
  it("treats % and _ in the typed name as text", async () => {
    await clientRow(practiceId, "Πελάτης Ένα");
    await clientRow(practiceId, "Ποσοστό 50%% ΕΠΕ");
    for (const name of ["%%%%", "____", "αβγδ%", "π%λατησ"]) {
      const res = await send("GET", `/clients/duplicates?name=${encodeURIComponent(name)}`);
      expect(res.statusCode, name).toBe(200);
      expect(ClientDuplicatesResponse.parse(res.json()).clients, name).toEqual([]);
    }
    const literal = await send("GET", `/clients/duplicates?name=${encodeURIComponent("50%%")}`);
    expect(ClientDuplicatesResponse.parse(literal.json()).clients.map((c) => c.name)).toEqual(["Ποσοστό 50%% ΕΠΕ"]);
  });

  it("returns the client with its matter count, at most three, none from another practice, and nothing below four characters", async () => {
    const own = await clientRow(practiceId, "Δοκιμαστικός Πελάτης 1");
    for (let n = 2; n <= 5; n += 1) await clientRow(practiceId, `Δοκιμαστικός Πελάτης ${n}`);
    await clientRow(otherPracticeId, "Δοκιμαστικός Ξένος");
    const categoryId = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [practiceId]);
    await q(
      `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, created_by)
       values ($1, $2, 'Φ-2026/001', 2026, 1, $3, 'Α', 'α', 'active', $4, '2026-01-01', $4)`,
      [practiceId, own, categoryId, personId],
    );
    const hits = ClientDuplicatesResponse.parse((await send("GET", `/clients/duplicates?name=${encodeURIComponent("δοκιμαστικοσ")}`)).json()).clients;
    expect(hits.map((c) => c.name)).toEqual(["Δοκιμαστικός Πελάτης 1", "Δοκιμαστικός Πελάτης 2", "Δοκιμαστικός Πελάτης 3"]);
    expect(hits[0]).toMatchObject({ id: own, matterCount: 1 });
    expect(ClientDuplicatesResponse.parse((await send("GET", `/clients/duplicates?name=${encodeURIComponent("δοκ")}`)).json()).clients).toEqual([]);
  });

  it("records one view with the length of the name and the number of hits, and none of the name", async () => {
    await clientRow(practiceId, "Μυστικός Πελάτης");
    await send("GET", `/clients/duplicates?name=${encodeURIComponent("μυστικοσ")}`);
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({ action: "view", entityType: "client_duplicates" });
    expect(audit.entries[0]?.meta).toEqual({ length: 8, count: 1 });
    expect(JSON.stringify(audit.entries[0])).not.toContain("μυστικ");
  });
});
