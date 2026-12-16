// Integration tests of the matter count of a category on the worker schema (SPEC §5.5): archived matters count, a matter
// of another practice never does (even one whose row names this practice's category), an edit answers the current
// count, an archived category keeps its count, and no read writes an audit row.
// Self-contained (src/ cannot import test/): its own pool on DATABASE_URL.
import { CategoryListResponse, CategorySchema } from "@nomodesk/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import { createClock } from "../../lib/clock.js";
import type { AuthContext } from "../../lib/types.js";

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

interface Office {
  practiceId: string;
  admin: string;
  client: string;
  categories: Record<"civil" | "family" | "empty" | "retired", string>;
}

let seq = 0;

async function office(name: string): Promise<Office> {
  const practiceId = await one(`insert into practices (name) values ($1) returning id`, [name]);
  const admin = await one(
    `insert into people (practice_id, kind, full_name, initials, is_admin) values ($1, 'user', 'Μαρία Θεοδωρίδου', 'ΜΘ', true) returning id`,
    [practiceId],
  );
  const client = await one(
    `insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Πελάτης ΑΕ', 'legal', 'πελατης αε', $2) returning id`,
    [practiceId, admin],
  );
  const category = (label: string, sortOrder: number, archived = false) =>
    one(
      `insert into categories (practice_id, name, group_name, sort_order, archived) values ($1, $2, 'Αστικό', $3, $4) returning id`,
      [practiceId, label, sortOrder, archived],
    );
  return {
    practiceId,
    admin,
    client,
    categories: {
      civil: await category("Ενοχικό", 1),
      family: await category("Οικογενειακό", 2),
      empty: await category("Ναυτικό", 3),
      retired: await category("Παλαιό", 4, true),
    },
  };
}

/** A matter row of `owner` (its practice, client and lead) in the given category, active or archived. */
async function matter(owner: Office, categoryId: string, status: "active" | "archived" = "active"): Promise<string> {
  seq += 1;
  return one(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, closed_on, created_by)
     values ($1, $2, $3, 2026, $4, $5, 'Φάκελος', 'φακελος', $6, $7, '2026-10-01', $8, $7) returning id`,
    [owner.practiceId, owner.client, `Φ-2026/${String(seq).padStart(3, "0")}`, seq, categoryId, status, owner.admin, status === "archived" ? "2026-12-01" : null],
  );
}

let a: Office;
let b: Office;
let app: FastifyInstance | null = null;
let audit: Recorder;

async function start(): Promise<FastifyInstance> {
  audit = new Recorder();
  const callers: Record<string, AuthContext> = {
    a: { personId: a.admin, practiceId: a.practiceId, isAdmin: true, authUserId: "auth-a" },
    b: { personId: b.admin, practiceId: b.practiceId, isAdmin: true, authUserId: "auth-b" },
  };
  app = await buildApp({
    audit,
    clock: createClock("2026-12-14T09:00:00+02:00"),
    sessionResolver: async (request: FastifyRequest) => {
      const name = request.headers["x-test-person"];
      return typeof name === "string" ? (callers[name] ?? null) : null;
    },
  });
  return app;
}

const send = (who: string, method: "GET" | "POST" | "PATCH", url: string, payload?: object) =>
  (app as FastifyInstance).inject({ method, url, headers: { "x-test-person": who }, ...(payload ? { payload } : {}) });

async function counts(who: string): Promise<Record<string, number>> {
  const res = await send(who, "GET", "/categories");
  expect(res.statusCode).toBe(200);
  const body = CategoryListResponse.parse(res.json());
  return Object.fromEntries(body.categories.map((c) => [c.name, c.matterCount]));
}

beforeEach(async () => {
  await q(`truncate table practices restart identity cascade`);
  seq = 0;
  a = await office("Γραφείο Α");
  b = await office("Γραφείο Β");
  await matter(a, a.categories.civil);
  await matter(a, a.categories.civil, "archived");
  await matter(a, a.categories.family, "archived");
  await matter(a, a.categories.retired);
  await matter(a, a.categories.retired, "archived");
  await matter(b, b.categories.civil);
  await matter(b, b.categories.empty);
  await start();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("matter counts of GET /categories", () => {
  it("counts active and archived matters of the practice and lists every active category, also an empty one", async () => {
    expect(await counts("a")).toEqual({ Ενοχικό: 2, Οικογενειακό: 1, Ναυτικό: 0 });
    expect(await counts("b")).toEqual({ Ενοχικό: 1, Οικογενειακό: 0, Ναυτικό: 1 });
  });

  it("never counts a matter of another practice, even one whose row names this practice's category", async () => {
    // A row the API would never write (the matters module checks the category's practice); the count must still hold.
    await matter(b, a.categories.civil);
    expect((await counts("a"))["Ενοχικό"]).toBe(2);
  });

  it("keeps the order of the list and writes no audit row", async () => {
    const res = await send("a", "GET", "/categories");
    const names = CategoryListResponse.parse(res.json()).categories.map((c) => c.name);
    expect(names).toEqual(["Ενοχικό", "Οικογενειακό", "Ναυτικό"]);
    expect(audit.entries).toEqual([]);
  });
});

describe("matter counts of category writes", () => {
  it("answers a created category with 0", async () => {
    const res = await send("a", "POST", "/categories", { name: "Εμπορικό", groupName: "Εμπορικό" });
    expect(res.statusCode).toBe(201);
    expect(CategorySchema.parse(res.json()).matterCount).toBe(0);
  });

  it("answers a rename, an edit that changes nothing and an archive with the current count", async () => {
    const renamed = await send("a", "PATCH", `/categories/${a.categories.civil}`, { name: "Ενοχικό δίκαιο" });
    expect(renamed.statusCode).toBe(200);
    expect(CategorySchema.parse(renamed.json())).toMatchObject({ name: "Ενοχικό δίκαιο", matterCount: 2 });

    const unchanged = await send("a", "PATCH", `/categories/${a.categories.family}`, { name: "Οικογενειακό" });
    expect(unchanged.statusCode).toBe(200);
    expect(CategorySchema.parse(unchanged.json()).matterCount).toBe(1);

    const archived = await send("a", "PATCH", `/categories/${a.categories.family}`, { archived: true });
    expect(archived.statusCode).toBe(200);
    expect(CategorySchema.parse(archived.json())).toMatchObject({ archived: true, matterCount: 1 });
  });

  it("keeps the count of an archived category that still holds matters", async () => {
    const res = await send("a", "PATCH", `/categories/${a.categories.retired}`, { groupName: "Ιστορικό" });
    expect(res.statusCode).toBe(200);
    expect(CategorySchema.parse(res.json())).toMatchObject({ archived: true, matterCount: 2 });
  });

  it("never counts a matter of another practice in an edit's answer", async () => {
    await matter(b, a.categories.empty);
    const res = await send("a", "PATCH", `/categories/${a.categories.empty}`, { sortOrder: 9 });
    expect(res.statusCode).toBe(200);
    expect(CategorySchema.parse(res.json()).matterCount).toBe(0);
  });
});
