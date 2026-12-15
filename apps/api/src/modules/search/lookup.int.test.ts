// Integration tests of GET /lookup on the worker schema, fixtures in SQL: wildcards typed in the query are text, the SQL
// fold of the columns without a stored search twin equals normalizeGreek, practice scope on every join, the order of
// clients (prefix first, Greek before Latin), the limits, the audit row and the blank and NUL queries. Self-contained
// (src/ cannot import test/): its own pool on DATABASE_URL, which the integration setup points at the worker schema.
import { LookupResponse, normalizeGreek } from "@nomodesk/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import { FOLD_FROM, FOLD_TO } from "./text.js";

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
  failing = false;
  async record(_db: unknown, entry: AuditEntry): Promise<void> {
    if (this.failing) throw new Error("audit insert failed (builder test)");
    this.entries.push(structuredClone(entry));
  }
}

const PERSON_HEADER = "x-test-person";
let practiceId = "";
let otherPracticeId = "";
let personId = "";
let categoryId = "";
let otherCategoryId = "";
let otherPersonId = "";
let app: FastifyInstance;
let audit: Recorder;

async function client(practice: string, name: string, shortName: string | null = null): Promise<string> {
  return one(
    `insert into clients (practice_id, name, short_name, type, name_search, created_by)
     values ($1, $2, $3, 'legal', $4, $5) returning id`,
    [practice, name, shortName, normalizeGreek(name), practice === practiceId ? personId : otherPersonId],
  );
}
async function matter(
  practice: string,
  clientId: string,
  code: string,
  title: string,
  options: { status?: "active" | "archived"; openedOn?: string; category?: string } = {},
): Promise<string> {
  const status = options.status ?? "active";
  const who = practice === practiceId ? personId : otherPersonId;
  const seq = Number(code.slice(-3));
  return one(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, closed_on, created_by)
     values ($1, $2, $3, 2026, $4, $5, $6, $7, $8, $9, $10, $11, $9) returning id`,
    [
      practice,
      clientId,
      code,
      seq,
      options.category ?? (practice === practiceId ? categoryId : otherCategoryId),
      title,
      normalizeGreek(title),
      status,
      who,
      options.openedOn ?? "2026-01-01",
      status === "archived" ? "2026-06-30" : null,
    ],
  );
}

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
  categoryId = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'ΑΣΤΙΚΌ ΔΊΚΑΙΟ', 'Αστικό', 1) returning id`, [practiceId]);
  otherCategoryId = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'ΑΣΤΙΚΌ ΔΊΚΑΙΟ', 'Αστικό', 1) returning id`, [otherPracticeId]);
});

afterEach(() => {
  audit.failing = false;
});

async function lookup(text: string): Promise<LookupResponse> {
  const res = await app.inject({ method: "GET", url: `/lookup?q=${encodeURIComponent(text)}`, headers: { [PERSON_HEADER]: "mo" } });
  expect(res.statusCode, text).toBe(200);
  return LookupResponse.parse(res.json());
}

describe("wildcards in the query", () => {
  it("treats % and _ as the characters they are, not as LIKE wildcards", async () => {
    await client(practiceId, "Ποσοστό 50% ΕΠΕ");
    await client(practiceId, "Snake_case Ltd");
    await client(practiceId, "Απλός Πελάτης");
    const percent = await lookup("%");
    expect(percent.clients.map((c) => c.name)).toEqual(["Ποσοστό 50% ΕΠΕ"]);
    expect((await lookup("50%")).clients.map((c) => c.name)).toEqual(["Ποσοστό 50% ΕΠΕ"]);
    expect((await lookup("%%")).clients).toEqual([]);
    expect((await lookup("_")).clients.map((c) => c.name)).toEqual(["Snake_case Ltd"]);
    expect((await lookup("____")).clients).toEqual([]);
    expect((await lookup("!")).clients).toEqual([]);
    expect((await lookup("%π%")).clients).toEqual([]);
  });

  it("applies the same rule to matter text", async () => {
    const c = await client(practiceId, "Απλός Πελάτης");
    await matter(practiceId, c, "Φ-2026/001", "Αγωγή 100% αποζημίωση");
    await matter(practiceId, c, "Φ-2026/002", "Αγωγή αναγνώρισης");
    expect((await lookup("%")).matters.map((m) => m.code)).toEqual(["Φ-2026/001"]);
    expect((await lookup("_")).matters).toEqual([]);
  });
});

describe("accent, case and final sigma", () => {
  it("finds a client by short name whatever the accent, case and final sigma of the short name and of the query", async () => {
    await client(practiceId, "Εταιρεία Χ Α.Ε.", "ΚΑΛΑΜΑΡΙΆΣ Ύ");
    for (const text of ["καλαμαριασ υ", "ΚΑΛΑΜΑΡΙΑΣ", "Καλαμαριάς", "καλαμαριάσ"]) {
      expect((await lookup(text)).clients.map((c) => c.name), text).toEqual(["Εταιρεία Χ Α.Ε."]);
    }
  });

  it("finds a matter by code with a Greek capital, by title, by category and by the client's short name", async () => {
    const c = await client(practiceId, "Εταιρεία Χ Α.Ε.", "ΒΟΡΤΥΠ");
    await matter(practiceId, c, "Φ-2026/033", "Μίσθωση καταστήματος");
    for (const text of ["φ-2026/033", "Φ-2026/033", "033", "ΜΙΣΘΩΣΗ", "αστικο δικαιο", "αστικό δίκαιο", "βορτυπ"]) {
      expect((await lookup(text)).matters.map((m) => m.code), text).toEqual(["Φ-2026/033"]);
    }
  });

  it("folds the stored columns in SQL exactly as normalizeGreek folds the query", async () => {
    const samples = ["ΑΣΤΙΚΌ ΔΊΚΑΙΟ", "Ιατρ. Κέντρο Καλαμαριάς", "ΎΫ ΐ ΰ ς Σ", "Φ-2026/033", "Nordwind Logistics GmbH", "ΩΜΈΓΑ"];
    for (const sample of samples) {
      const rows = await q<{ folded: string }>(`select translate(lower($1::text), $2::text, $3::text) as folded`, [sample, FOLD_FROM, FOLD_TO]);
      expect(rows[0]?.folded, sample).toBe(normalizeGreek(sample));
    }
  });
});

describe("scope", () => {
  it("never returns a client or matter of another practice, also when the other practice matches better", async () => {
    const own = await client(practiceId, "Κοινό Όνομα Α.Ε.");
    const foreign = await client(otherPracticeId, "Κοινό Όνομα Ξένου Α.Ε.", "Κοινό");
    await matter(practiceId, own, "Φ-2026/010", "Κοινή υπόθεση");
    await matter(otherPracticeId, foreign, "Φ-2026/011", "Κοινή υπόθεση ξένου");
    const found = await lookup("κοιν");
    expect(found.clients.map((c) => c.id)).toEqual([own]);
    expect(found.matters.map((m) => m.code)).toEqual(["Φ-2026/010"]);
    expect(found.clients[0]).toMatchObject({ activeMatterCount: 1, archivedMatterCount: 0 });
  });

  it("counts only the matters of the practice for a client that has them", async () => {
    const own = await client(practiceId, "Πελάτης Α");
    await matter(practiceId, own, "Φ-2026/020", "Α", { status: "archived" });
    await matter(practiceId, own, "Φ-2026/021", "Β");
    expect((await lookup("πελατησ")).clients[0]).toMatchObject({ activeMatterCount: 1, archivedMatterCount: 1 });
  });
});

describe("order and limits", () => {
  it("lists names that start with the query first, then by name with Greek before Latin, at most five", async () => {
    for (const name of ["Beta Test", "Άλφα Test", "Test Gamma", "Test Alpha", "Ωμέγα test", "Zeta Test", "Test Delta"]) await client(practiceId, name);
    const names = (await lookup("test")).clients.map((c) => c.name);
    expect(names).toEqual(["Test Alpha", "Test Delta", "Test Gamma", "Άλφα Test", "Ωμέγα test"]);
  });

  it("lists six matters, active before archived, newest opening first, and a step only for an active one", async () => {
    const c = await client(practiceId, "Πελάτης Β");
    for (let n = 1; n <= 8; n += 1) {
      await matter(practiceId, c, `Φ-2026/${String(100 + n)}`, `Test ${n}`, {
        status: n > 5 ? "archived" : "active",
        openedOn: n > 5 ? `2026-01-0${n - 5}` : `2026-11-0${n}`,
      });
    }
    const found = await lookup("test");
    expect(found.matters.map((m) => m.code)).toEqual(["Φ-2026/105", "Φ-2026/104", "Φ-2026/103", "Φ-2026/102", "Φ-2026/101", "Φ-2026/108"]);
    expect(found.mode).toBe("search");
    expect(found.businessDate).toBe("2026-12-14");
  });

  it("answers a one-character query within the limits", async () => {
    for (let n = 0; n < 30; n += 1) {
      const c = await client(practiceId, `Αλφα Πελάτης ${n}`);
      await matter(practiceId, c, `Φ-2026/${String(200 + n)}`, `Αλφα ${n}`);
    }
    const found = await lookup("α");
    expect(found.clients).toHaveLength(5);
    expect(found.matters).toHaveLength(6);
  });
});

describe("the query text itself", () => {
  it("answers a blank query with the recent lists and a NUL character without an error", async () => {
    await client(practiceId, "Πελάτης Γ");
    expect((await lookup("   ")).mode).toBe("recent");
    const res = await app.inject({ method: "GET", url: "/lookup?q=a%00b", headers: { [PERSON_HEADER]: "mo" } });
    expect(res.statusCode).toBe(200);
    expect(LookupResponse.parse(res.json()).clients).toEqual([]);
  });

  it("refuses a query of 101 characters and an unknown query key", async () => {
    const long = await app.inject({ method: "GET", url: `/lookup?q=${"α".repeat(101)}`, headers: { [PERSON_HEADER]: "mo" } });
    expect(long.statusCode).toBe(400);
    const extra = await app.inject({ method: "GET", url: "/lookup?q=α&limit=100", headers: { [PERSON_HEADER]: "mo" } });
    expect(extra.statusCode).toBe(400);
  });

  it("answers 401 without a session", async () => {
    expect((await app.inject({ method: "GET", url: "/lookup?q=α" })).statusCode).toBe(401);
  });
});

describe("audit", () => {
  it("records one view with the length of the query and the counts, and none of the text", async () => {
    await client(practiceId, "Μυστικός Πελάτης");
    await lookup("μυστικ");
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({ action: "view", entityType: "lookup", actorPersonId: personId, practiceId });
    expect(audit.entries[0]?.meta).toEqual({ length: 6, clientCount: 1, matterCount: 0 });
    expect(JSON.stringify(audit.entries[0])).not.toContain("μυστικ");
  });

  it("fails the request, and sends no data, when the audit row cannot be written", async () => {
    await client(practiceId, "Μυστικός Πελάτης");
    audit.failing = true;
    const res = await app.inject({ method: "GET", url: `/lookup?q=${encodeURIComponent("μυστικ")}`, headers: { [PERSON_HEADER]: "mo" } });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain("Μυστικός");
  });
});
