// Integration tests of the step, one-click time, Σήμερα and timeline routes on the worker schema, with fixtures written
// in SQL: concurrent clicks, double submit, archived and foreign matters, the business date, scope, paging over rows
// that share a timestamp, audit rows. Self-contained (src/ cannot import test/): its own pool on DATABASE_URL, which the
// integration setup points at the worker schema.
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

const UNKNOWN = "99999999-9999-4999-8999-999999999999";
const HEADER = "x-test-person";

interface World {
  practiceId: string;
  otherPracticeId: string;
  mt: string;
  np: string;
  matter: string;
  rated: string;
  archived: string;
  otherMatter: string;
  otherStep: string;
}

async function person(practiceId: string, name: string, initials: string, rate: number, kind = "user") {
  return one(
    `insert into people (practice_id, kind, full_name, initials, email, default_rate_cents, is_admin)
     values ($1, $2, $3, $4, $5, $6, false) returning id`,
    [practiceId, kind, name, initials, `${initials.toLowerCase()}@office.example.test`, rate],
  );
}
async function matter(practiceId: string, client: string, category: string, lead: string, code: string, status = "active", rate: number | null = null) {
  const [, year, seq] = /(\d{4})\/(\d+)$/.exec(code) as RegExpExecArray;
  return one(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, rate_cents, opened_on, closed_on, created_by)
     values ($1, $2, $3, $4, $5, $6, 'Φάκελος', 'φακελος', $7, $8, $9, '2026-10-01', $10, $8) returning id`,
    [practiceId, client, code, Number(year), Number(seq), category, status, lead, rate, status === "archived" ? "2026-12-14" : null],
  );
}
async function step(practiceId: string, matterId: string, owner: string, title: string, due: string | null, status = "open") {
  return one(
    `insert into actions (practice_id, matter_id, title, owner_person_id, due_on, status, done_at, done_by, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $4) returning id`,
    [practiceId, matterId, title, owner, due, status, status === "done" ? new Date("2026-12-01T10:00:00Z") : null, status === "done" ? owner : null],
  );
}

async function buildWorld(): Promise<World> {
  await q(`truncate table practices restart identity cascade`);
  const practiceId = await one(`insert into practices (name) values ('Γραφείο Α') returning id`);
  const otherPracticeId = await one(`insert into practices (name) values ('Γραφείο Β') returning id`);
  const mt = await person(practiceId, "Μαρία Θεοδωρίδου", "ΜΘ", 15000);
  const np = await person(practiceId, "Νίκος Παπαδάκης", "ΝΠ", 11000);
  const otherPerson = await person(otherPracticeId, "Ξένος Χρήστης", "ΞΧ", 9000);
  const category = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [practiceId]);
  const otherCategory = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [otherPracticeId]);
  const client = await one(`insert into clients (practice_id, name, short_name, type, name_search, created_by) values ($1, 'Πελάτης ΑΕ', 'ΠΕΛ', 'legal', 'πελατης αε', $2) returning id`, [practiceId, mt]);
  const otherClient = await one(`insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Ξένος ΑΕ', 'legal', 'ξενος αε', $2) returning id`, [otherPracticeId, otherPerson]);
  const m = await matter(practiceId, client, category, mt, "Φ-2026/001");
  const rated = await matter(practiceId, client, category, mt, "Φ-2026/002", "active", 18000);
  const archived = await matter(practiceId, client, category, mt, "Φ-2025/010", "archived");
  const otherMatter = await matter(otherPracticeId, otherClient, otherCategory, otherPerson, "Φ-2026/001");
  const otherStep = await step(otherPracticeId, otherMatter, otherPerson, "Ξένο βήμα", "2026-12-14");
  return { practiceId, otherPracticeId, mt, np, matter: m, rated, archived, otherMatter, otherStep };
}

let app: FastifyInstance | null = null;
let audit: Recorder;
let world: World;

async function start(clockNow?: string): Promise<FastifyInstance> {
  audit = new Recorder();
  const people: Record<string, AuthContext> = {
    mt: { personId: world.mt, practiceId: world.practiceId, isAdmin: true, authUserId: "auth-mt" },
    np: { personId: world.np, practiceId: world.practiceId, isAdmin: false, authUserId: "auth-np" },
  };
  app = await buildApp({
    audit,
    ...(clockNow ? { clock: createClock(clockNow) } : {}),
    config: { LOG_LEVEL: "silent" },
    sessionResolver: async (request: FastifyRequest) => {
      const name = request.headers[HEADER];
      return typeof name === "string" ? (people[name] ?? null) : null;
    },
  });
  return app;
}

const as = (name: string) => ({ [HEADER]: name });

beforeEach(async () => {
  world = await buildWorld();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

async function quick(a: FastifyInstance, who: string, stepId: string, minutes: number) {
  return a.inject({ method: "POST", url: `/actions/${stepId}/quick-time`, headers: as(who), payload: { minutes } });
}

describe("one-click time", () => {
  it("counts every one of 8 clicks sent at the same moment on a step with no quick entry yet", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.matter, world.mt, "Σύνταξη", "2026-12-14");
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => quick(a, "mt", s, i % 2 === 0 ? 15 : 30)));
    expect(results.map((r) => r.statusCode)).toEqual(Array(8).fill(200));
    const rows = await q<{ minutes: number }>(`select minutes from events where source_action_id = $1`, [s]);
    expect(rows).toEqual([{ minutes: 4 * 15 + 4 * 30 }]);
    // The answers add up: the largest total any click saw is the final one.
    const totals = results.map((r) => (r.json() as { minutes: number }).minutes);
    expect(Math.max(...totals)).toBe(180);
    expect(new Set(totals).size).toBe(8);
  });

  it("counts clicks that arrive while the entry already exists", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.matter, world.mt, "Σύνταξη", "2026-12-14");
    expect((await quick(a, "mt", s, 15)).statusCode).toBe(200);
    const results = await Promise.all([quick(a, "mt", s, 15), quick(a, "mt", s, 15)]);
    expect(results.map((r) => r.statusCode)).toEqual([200, 200]);
    expect(await q(`select minutes from events where source_action_id = $1`, [s])).toEqual([{ minutes: 45 }]);
  });

  it("treats a repeated identical request as a new click", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.matter, world.mt, "Σύνταξη", "2026-12-14");
    await quick(a, "mt", s, 15);
    const second = await quick(a, "mt", s, 15);
    expect((second.json() as { minutes: number }).minutes).toBe(30);
  });

  it("keeps one entry per author: a colleague's click on the same step starts her own entry at her own rate", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.matter, world.mt, "Κοινό βήμα", "2026-12-14");
    await quick(a, "mt", s, 15);
    const res = await quick(a, "np", s, 30);
    expect(res.json()).toMatchObject({ minutes: 30, myMinutesToday: 30, officeMinutesToday: 45 });
    const rows = await q(`select minutes, rate_cents from events where source_action_id = $1 order by minutes`, [s]);
    expect(rows).toEqual([{ minutes: 15, rate_cents: 15000 }, { minutes: 30, rate_cents: 11000 }]);
  });

  it("takes the matter's rate when it has one and keeps the snapshot of the first click", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.rated, world.mt, "Με ειδική τιμή", "2026-12-14");
    await quick(a, "mt", s, 15);
    await q(`update matters set rate_cents = 25000 where id = $1`, [world.rated]);
    await quick(a, "mt", s, 15);
    expect(await q(`select minutes, rate_cents, billable from events where source_action_id = $1`, [s])).toEqual([
      { minutes: 30, rate_cents: 18000, billable: true },
    ]);
  });

  it("dates the entry by the business clock in Athens, not the UTC date", async () => {
    // 23:30 UTC on 14/12 is 01:30 on 15/12 in Athens.
    const a = await start("2026-12-14T23:30:00Z");
    const s = await step(world.practiceId, world.matter, world.mt, "Αργά το βράδυ", "2026-12-15");
    const res = await quick(a, "mt", s, 15);
    expect(res.json()).toMatchObject({ occurredOn: "2026-12-15" });
    expect(await q<{ d: string }>(`select occurred_on::text as d from events where source_action_id = $1`, [s])).toEqual([{ d: "2026-12-15" }]);
  });

  it("answers 409 on a completed step and writes nothing", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.matter, world.mt, "Έτοιμο", "2026-12-10", "done");
    const res = await quick(a, "mt", s, 15);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: "action.done" });
    expect(await q(`select 1 from events`)).toHaveLength(0);
    expect(audit.entries).toHaveLength(0);
  });

  it("answers 409 matter.archived on an archived matter", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.archived, world.mt, "Παλιό", "2026-12-14");
    const res = await quick(a, "mt", s, 15);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: "matter.archived" });
    expect(await q(`select 1 from events`)).toHaveLength(0);
  });

  it("answers 404 for an unknown step and for a step of another practice", async () => {
    const a = await start();
    expect((await quick(a, "mt", UNKNOWN, 15)).statusCode).toBe(404);
    expect((await quick(a, "mt", world.otherStep, 15)).statusCode).toBe(404);
    expect(await q(`select 1 from events`)).toHaveLength(0);
  });

  it("answers 409 time.day-limit instead of failing when a day would pass 1 440 minutes", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.matter, world.mt, "Πολύς χρόνος", "2026-12-14");
    await quick(a, "mt", s, 15);
    await q(`update events set minutes = 1430 where source_action_id = $1`, [s]);
    const res = await quick(a, "mt", s, 15);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: "time.day-limit" });
    expect(await q(`select minutes from events where source_action_id = $1`, [s])).toEqual([{ minutes: 1430 }]);
  });

  it("records one quick_time row with field names only", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.matter, world.mt, "Σύνταξη", "2026-12-14");
    await quick(a, "mt", s, 30);
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({ action: "quick_time", entityType: "action", entityId: s, matterId: world.matter, meta: { fields: ["minutes"] } });
    expect(JSON.stringify(audit.entries[0]?.meta)).not.toContain("Σύνταξη");
  });
});

describe("complete and reopen", () => {
  const post = (a: FastifyInstance, url: string, who = "np") => a.inject({ method: "POST", url, headers: as(who) });

  it("keeps the first completion when the request is sent twice and records one audit row", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.matter, world.mt, "Βήμα", "2026-12-14");
    const first = await post(a, `/actions/${s}/complete`);
    const before = await q(`select done_at, done_by from actions where id = $1`, [s]);
    const second = await post(a, `/actions/${s}/complete`, "mt");
    expect([first.statusCode, second.statusCode]).toEqual([200, 200]);
    expect(second.json()).toMatchObject({ status: "done", doneBy: world.np });
    expect(await q(`select done_at, done_by from actions where id = $1`, [s])).toEqual(before);
    expect(audit.entries.map((e) => e.action)).toEqual(["complete"]);
  });

  it("leaves an open step open when reopen is sent for it and records nothing", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.matter, world.mt, "Βήμα", "2026-12-14");
    const res = await post(a, `/actions/${s}/reopen`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "open", doneAt: null, doneBy: null });
    expect(audit.entries).toHaveLength(0);
  });

  it("completes and reopens with one audit row each, and a reopened step is open again without completion data", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.matter, world.mt, "Βήμα", "2026-12-14");
    await post(a, `/actions/${s}/complete`);
    const reopened = await post(a, `/actions/${s}/reopen`);
    expect(reopened.json()).toMatchObject({ status: "open", doneAt: null, doneBy: null });
    expect(audit.entries.map((e) => e.action)).toEqual(["complete", "reopen"]);
    expect(audit.entries[0]).toMatchObject({ entityType: "action", entityId: s, matterId: world.matter });
  });

  it("settles two simultaneous completions on one done_at", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.matter, world.mt, "Βήμα", "2026-12-14");
    const results = await Promise.all([post(a, `/actions/${s}/complete`, "np"), post(a, `/actions/${s}/complete`, "mt")]);
    expect(results.map((r) => r.statusCode)).toEqual([200, 200]);
    expect(audit.entries.filter((e) => e.action === "complete")).toHaveLength(1);
    const doneBy = (await q<{ done_by: string }>(`select done_by from actions where id = $1`, [s]))[0]?.done_by;
    expect(results.map((r) => (r.json() as { doneBy: string }).doneBy)).toEqual([doneBy, doneBy]);
  });

  it("refuses complete and reopen on an archived matter with 409 and a foreign or unknown step with 404", async () => {
    const a = await start();
    const old = await step(world.practiceId, world.archived, world.mt, "Παλιό", "2026-01-01", "done");
    for (const url of [`/actions/${old}/complete`, `/actions/${old}/reopen`]) {
      const res = await post(a, url);
      expect(res.statusCode, url).toBe(409);
      expect(res.json(), url).toMatchObject({ code: "matter.archived" });
    }
    for (const id of [UNKNOWN, world.otherStep]) {
      expect((await post(a, `/actions/${id}/complete`)).statusCode).toBe(404);
      expect((await post(a, `/actions/${id}/reopen`)).statusCode).toBe(404);
    }
    expect(await q(`select 1 from actions where id = $1 and status = 'open'`, [world.otherStep])).toHaveLength(1);
  });
});

describe("Σήμερα", () => {
  it("leaves out a step due today on a matter archived an hour ago", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.matter, world.mt, "Σήμερα", "2026-12-14");
    expect(((await a.inject({ method: "GET", url: "/today", headers: as("mt") })).json() as { today: unknown[] }).today).toHaveLength(1);
    await q(`update matters set status = 'archived', closed_on = '2026-12-14' where id = $1`, [world.matter]);
    const after = await a.inject({ method: "GET", url: "/today", headers: as("mt") });
    expect(after.body).not.toContain(s);
  });

  it("shows only the caller's steps and entries with scope me, the whole office otherwise, and both totals either way", async () => {
    const a = await start();
    const mine = await step(world.practiceId, world.matter, world.mt, "Της Μαρίας", "2026-12-14");
    const theirs = await step(world.practiceId, world.matter, world.np, "Του Νίκου", "2026-12-15");
    await quick(a, "mt", mine, 15);
    await quick(a, "np", theirs, 30);
    type Body = { date: string; today: Array<{ id: string; loggedTodayMinutes: number; clientShortName: string | null }>; upcoming: Array<{ id: string; loggedTodayMinutes: number }>; logged: { events: Array<{ minutes: number }>; myMinutes: number; officeMinutes: number } };
    const office = (await a.inject({ method: "GET", url: "/today", headers: as("mt") })).json() as Body;
    expect(office.date).toBe("2026-12-14");
    expect(office.today.map((s) => s.id)).toEqual([mine]);
    expect(office.upcoming.map((s) => s.id)).toEqual([theirs]);
    expect(office.today[0]).toMatchObject({ loggedTodayMinutes: 15, clientShortName: "ΠΕΛ" });
    // The colleague's minutes are not "καταγράφηκαν N′ σήμερα" of the caller's row.
    expect(office.upcoming[0]?.loggedTodayMinutes).toBe(0);
    expect(office.logged.events.map((e) => e.minutes)).toEqual([30, 15]);
    expect(office.logged).toMatchObject({ myMinutes: 15, officeMinutes: 45 });

    const me = (await a.inject({ method: "GET", url: "/today?scope=me", headers: as("mt") })).json() as Body;
    expect(me.today.map((s) => s.id)).toEqual([mine]);
    expect(me.upcoming).toEqual([]);
    expect(me.logged.events.map((e) => e.minutes)).toEqual([15]);
    expect(me.logged).toMatchObject({ myMinutes: 15, officeMinutes: 45 });
  });

  it("computes its windows from the Athens date at the clock's instant", async () => {
    const a = await start("2026-12-14T23:30:00Z");
    const s15 = await step(world.practiceId, world.matter, world.mt, "Αύριο της UTC", "2026-12-15");
    const s14 = await step(world.practiceId, world.matter, world.mt, "Χθες της Αθήνας", "2026-12-14");
    const body = (await a.inject({ method: "GET", url: "/today", headers: as("mt") })).json() as {
      date: string; overdue: Array<{ id: string }>; today: Array<{ id: string }>;
    };
    expect(body.date).toBe("2026-12-15");
    expect(body.today.map((s) => s.id)).toEqual([s15]);
    expect(body.overdue.map((s) => s.id)).toEqual([s14]);
  });

  it("never shows the steps or entries of another practice", async () => {
    const a = await start();
    const res = await a.inject({ method: "GET", url: "/today", headers: as("mt") });
    expect(res.body).not.toContain(world.otherStep);
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({ action: "view", entityType: "today", actorPersonId: world.mt });
  });
});

describe("timeline", () => {
  async function event(matterId: string, on: string, from: string | null, createdAt: string, note = "σημείωση") {
    return one(
      `insert into events (practice_id, matter_id, occurred_on, start_time, end_time, minutes, kind, note, author_person_id, billable, rate_cents, source, created_by, created_at)
       values ($1, $2, $3, $4::time, case when $4::text is null then null else ($4::time + interval '30 minutes') end, 0, 'note', $5, $6, true, 15000, 'composer', $6, $7::timestamptz) returning id`,
      [world.practiceId, matterId, on, from, note, world.mt, createdAt],
    );
  }

  it("lists the untimed entries of a day after its timed ones", async () => {
    const a = await start();
    const untimed = await event(world.matter, "2026-12-14", null, "2026-12-14T09:00:00Z");
    const late = await event(world.matter, "2026-12-14", "17:00", "2026-12-14T07:00:00Z");
    const early = await event(world.matter, "2026-12-14", "08:00", "2026-12-14T08:00:00Z");
    const older = await event(world.matter, "2026-12-13", "18:00", "2026-12-13T08:00:00Z");
    const res = await a.inject({ method: "GET", url: `/matters/${world.matter}/events`, headers: as("mt") });
    expect((res.json() as { events: Array<{ id: string }> }).events.map((e) => e.id)).toEqual([late, early, untimed, older]);
  });

  it("pages over entries that share the same instant without skipping or repeating one", async () => {
    const a = await start();
    const instant = "2026-12-14 07:00:00.123456+00";
    const ids: string[] = [];
    for (let i = 0; i < 7; i += 1) ids.push(await event(world.matter, "2026-12-14", i < 3 ? null : "10:00", instant));
    // Also entries one microsecond apart inside the same millisecond.
    ids.push(await event(world.matter, "2026-12-14", null, "2026-12-14 07:00:00.123457+00"));
    ids.push(await event(world.matter, "2026-12-14", null, "2026-12-14 07:00:00.123458+00"));
    const all = await a.inject({ method: "GET", url: `/matters/${world.matter}/events?limit=100`, headers: as("mt") });
    const expected = (all.json() as { events: Array<{ id: string }> }).events.map((e) => e.id);
    expect(expected).toHaveLength(9);

    const seen: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 12; guard += 1) {
      const url: string = `/matters/${world.matter}/events?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const page = (await a.inject({ method: "GET", url, headers: as("mt") })).json() as { events: Array<{ id: string }>; nextCursor: string | null };
      seen.push(...page.events.map((e) => e.id));
      cursor = page.nextCursor;
      if (cursor === null) break;
    }
    expect(seen).toEqual(expected);
    expect(new Set(seen).size).toBe(9);
    expect([...seen].sort()).toEqual([...ids].sort());
  });

  it("answers 400 for a tampered cursor, 404 for another practice's matter, and carries an empty page for a matter without entries", async () => {
    const a = await start();
    const bad = await a.inject({ method: "GET", url: `/matters/${world.matter}/events?cursor=abc`, headers: as("mt") });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ code: "pagination.invalid-cursor" });
    expect((await a.inject({ method: "GET", url: `/matters/${world.otherMatter}/events`, headers: as("mt") })).statusCode).toBe(404);
    expect((await a.inject({ method: "GET", url: `/matters/${UNKNOWN}/events`, headers: as("mt") })).statusCode).toBe(404);
    const empty = await a.inject({ method: "GET", url: `/matters/${world.rated}/events`, headers: as("mt") });
    expect(empty.json()).toEqual({ events: [], nextCursor: null });
  });

  it("shows a quick entry with its rate snapshot and amount, and records one read row without the notes", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.matter, world.mt, "Μυστικός τίτλος βήματος", "2026-12-14");
    await quick(a, "mt", s, 30);
    audit.entries.length = 0;
    const res = await a.inject({ method: "GET", url: `/matters/${world.matter}/events`, headers: as("mt") });
    const [event] = (res.json() as { events: Array<Record<string, unknown>> }).events;
    expect(event).toMatchObject({ minutes: 30, rateCents: 15000, amountCents: 7500, source: "quick", sourceActionId: s, billable: true, links: [], attachments: [] });
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({ action: "read", matterId: world.matter, actorPersonId: world.mt });
    expect(JSON.stringify(audit.entries[0])).not.toContain("Μυστικός");
  });
});
