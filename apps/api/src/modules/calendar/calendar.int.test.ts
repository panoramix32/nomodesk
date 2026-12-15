// Integration tests of `GET /calendar` on the worker schema: practice scoping, archived matters and done steps left out,
// the range edges, the caller's one-click minutes of today, the audit row with counts only, and the range refusals.
// Self-contained (src/ cannot import test/): its own pool on DATABASE_URL.
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CalendarResponse } from "@nomodesk/shared";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import type { AuthContext } from "../../lib/types.js";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
afterAll(async () => {
  await pool.end();
});

async function one(text: string, params: unknown[] = []): Promise<string> {
  const { rows } = await pool.query(text, params);
  return (rows[0] as { id: string }).id;
}

class Recorder implements AuditRecorder {
  entries: AuditEntry[] = [];
  failing = false;
  async record(_db: unknown, entry: AuditEntry): Promise<void> {
    if (this.failing) throw new Error("audit down");
    this.entries.push(structuredClone(entry));
  }
}

const HEADER = "x-test-person";
const TODAY = "2026-12-14";

interface World {
  practiceId: string;
  otherPracticeId: string;
  np: string;
  otherMt: string;
  matter: string;
  archived: string;
  otherMatter: string;
}

async function person(practiceId: string, name: string, initials: string) {
  return one(
    `insert into people (practice_id, kind, full_name, initials, email, default_rate_cents, is_admin)
     values ($1, 'user', $2, $3, $4, 10000, false) returning id`,
    [practiceId, name, initials, `${initials.toLowerCase()}-${practiceId.slice(0, 8)}@office.example.test`],
  );
}
async function matterRow(practiceId: string, client: string, category: string, lead: string, code: string, status = "active") {
  const [, year, seq] = /(\d{4})\/(\d+)$/.exec(code) as RegExpExecArray;
  return one(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, closed_on, created_by)
     values ($1, $2, $3, $4, $5, $6, 'Φάκελος', 'φακελος', $7, $8, '2026-01-01', $9, $8) returning id`,
    [practiceId, client, code, Number(year), Number(seq), category, status, lead, status === "archived" ? "2026-12-01" : null],
  );
}
async function stepRow(practiceId: string, matterId: string, owner: string, dueOn: string, status = "open") {
  return one(
    `insert into actions (practice_id, matter_id, title, owner_person_id, due_on, status, done_at, done_by, created_by)
     values ($1, $2, 'Βήμα', $3, $4, $5, $6, $7, $3) returning id`,
    [practiceId, matterId, owner, dueOn, status, status === "done" ? new Date("2026-12-01T10:00:00Z") : null, status === "done" ? owner : null],
  );
}
async function eventRow(practiceId: string, matterId: string, author: string, on: string, extra: { source?: string; action?: string; minutes?: number } = {}) {
  return one(
    `insert into events (practice_id, matter_id, occurred_on, minutes, kind, note, author_person_id, billable, rate_cents, source, source_action_id, created_by)
     values ($1, $2, $3, $4, 'note', 'κείμενο', $5, true, 10000, $6, $7, $5) returning id`,
    [practiceId, matterId, on, extra.minutes ?? 0, author, extra.source ?? "composer", extra.action ?? null],
  );
}

async function buildWorld(): Promise<World> {
  await pool.query(`truncate table practices restart identity cascade`);
  const practiceId = await one(`insert into practices (name) values ('Γραφείο Α') returning id`);
  const otherPracticeId = await one(`insert into practices (name) values ('Γραφείο Β') returning id`);
  const np = await person(practiceId, "Νίκος Παπαδάκης", "ΝΠ");
  const otherMt = await person(otherPracticeId, "Ξένη Διαχειρίστρια", "ΞΔ");
  const category = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [practiceId]);
  const otherCategory = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [otherPracticeId]);
  const client = await one(`insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Πελάτης ΑΕ', 'legal', 'πελατης αε', $2) returning id`, [practiceId, np]);
  const otherClient = await one(`insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Ξένος ΑΕ', 'legal', 'ξενος αε', $2) returning id`, [otherPracticeId, otherMt]);
  const matter = await matterRow(practiceId, client, category, np, "Φ-2026/001");
  const archived = await matterRow(practiceId, client, category, np, "Φ-2025/010", "archived");
  const otherMatter = await matterRow(otherPracticeId, otherClient, otherCategory, otherMt, "Φ-2026/001");
  return { practiceId, otherPracticeId, np, otherMt, matter, archived, otherMatter };
}

let app: FastifyInstance | null = null;
let audit: Recorder;
let world: World;

async function start(): Promise<FastifyInstance> {
  audit = new Recorder();
  const people: Record<string, AuthContext> = {
    np: { personId: world.np, practiceId: world.practiceId, isAdmin: false, authUserId: "auth-np" },
  };
  app = await buildApp({
    audit,
    config: { LOG_LEVEL: "silent" },
    sessionResolver: async (request: FastifyRequest) => {
      const name = request.headers[HEADER];
      return typeof name === "string" ? (people[name] ?? null) : null;
    },
  });
  return app;
}

const get = (a: FastifyInstance, url: string) => a.inject({ method: "GET", url, headers: { [HEADER]: "np" } });

beforeEach(async () => {
  world = await buildWorld();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("GET /calendar", () => {
  it("shows the practice's open steps and entries of active matters inside the range only", async () => {
    const a = await start();
    const first = await stepRow(world.practiceId, world.matter, world.np, "2026-12-01");
    const last = await stepRow(world.practiceId, world.matter, world.np, "2026-12-07");
    await stepRow(world.practiceId, world.matter, world.np, "2026-11-30");
    await stepRow(world.practiceId, world.matter, world.np, "2026-12-08");
    await stepRow(world.practiceId, world.matter, world.np, "2026-12-03", "done");
    await stepRow(world.practiceId, world.archived, world.np, "2026-12-03");
    await stepRow(world.otherPracticeId, world.otherMatter, world.otherMt, "2026-12-03");
    const entry = await eventRow(world.practiceId, world.matter, world.np, "2026-12-07");
    await eventRow(world.practiceId, world.archived, world.np, "2026-12-07");
    await eventRow(world.otherPracticeId, world.otherMatter, world.otherMt, "2026-12-07");

    const res = await get(a, "/calendar?from=2026-12-01&to=2026-12-07");
    expect(res.statusCode).toBe(200);
    const calendar = JSON.parse(res.body) as CalendarResponse;
    expect(calendar.days).toHaveLength(7);
    expect(calendar.days.flatMap((d) => d.steps.map((s) => [d.date, s.id]))).toEqual([["2026-12-01", first], ["2026-12-07", last]]);
    expect(calendar.days.flatMap((d) => d.events.map((e) => [d.date, e.id]))).toEqual([["2026-12-07", entry]]);
    expect(audit.entries).toEqual([expect.objectContaining({ action: "view", entityType: "calendar", meta: { stepCount: 2, eventCount: 1 } })]);
  });

  it("carries the caller's one-click minutes of today on a step", async () => {
    const a = await start();
    const step = await stepRow(world.practiceId, world.matter, world.np, TODAY);
    await eventRow(world.practiceId, world.matter, world.np, TODAY, { source: "quick", action: step, minutes: 30 });
    const calendar = JSON.parse((await get(a, `/calendar?from=${TODAY}&to=${TODAY}`)).body) as CalendarResponse;
    expect(calendar.days[0]?.steps.map((s) => s.loggedTodayMinutes)).toEqual([30]);
  });

  it("refuses 63 days, an end before the start and a missing bound with 400, and fails closed without the audit row", async () => {
    const a = await start();
    for (const url of ["/calendar?from=2026-12-01&to=2027-02-01", "/calendar?from=2026-12-02&to=2026-12-01", "/calendar?from=2026-12-01"]) {
      const res = await get(a, url);
      expect(res.statusCode, url).toBe(400);
    }
    expect((await get(a, "/calendar?from=2026-12-01&to=2027-01-31")).statusCode).toBe(200);
    audit.failing = true;
    const failed = await get(a, "/calendar?from=2026-12-01&to=2026-12-31");
    expect(failed.statusCode).toBe(500);
    expect(failed.body).not.toContain("days");
  });
});
