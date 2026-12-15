// Integration tests of writing the timeline on the worker schema: permissions with a positive control for each refusal,
// the frozen rate, external authors, times, links, "mark done" and next step, the delete hooks, audit rows, and the
// requests that arrive at the same moment. Self-contained (src/ cannot import test/): its own pool on DATABASE_URL.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { Writable } from "node:stream";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import type { AuthContext } from "../../lib/types.js";
import { resolveRateCents } from "./repo.js";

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
    if (this.failing) throw new Error("audit down");
    this.entries.push(structuredClone(entry));
  }
}

const HEADER = "x-test-person";
const TODAY = "2026-12-14";
const NOTE = "κείμενο δοκιμής";

interface World {
  practiceId: string;
  otherPracticeId: string;
  mt: string;
  np: string;
  tl: string;
  associate: string;
  strangerAssociate: string;
  otherMt: string;
  matter: string;
  rated: string;
  archived: string;
  otherMatter: string;
}

async function person(practiceId: string, name: string, initials: string, rate: number, kind = "user", admin = false) {
  return one(
    `insert into people (practice_id, kind, full_name, initials, email, default_rate_cents, is_admin)
     values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [practiceId, kind, name, initials, `${initials.toLowerCase()}@office.example.test`, rate, admin],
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
async function step(practiceId: string, matterId: string, owner: string, title: string, status = "open") {
  return one(
    `insert into actions (practice_id, matter_id, title, owner_person_id, due_on, status, done_at, done_by, created_by)
     values ($1, $2, $3, $4, '2026-12-20', $5, $6, $7, $4) returning id`,
    [practiceId, matterId, title, owner, status, status === "done" ? new Date("2026-12-01T10:00:00Z") : null, status === "done" ? owner : null],
  );
}
async function eventRow(w: World, matterId: string, createdBy: string, over: Record<string, unknown> = {}) {
  const v = { practice: w.practiceId, author: createdBy, minutes: 60, rate: 11000, start: null, end: null, source: "composer", sourceAction: null, on: TODAY, ...over };
  return one(
    `insert into events (practice_id, matter_id, occurred_on, start_time, end_time, minutes, kind, note, author_person_id, billable, rate_cents, source, source_action_id, created_by)
     values ($1, $2, $3, $4, $5, $6, 'note', 'αρχικό κείμενο', $7, true, $8, $9, $10, $11) returning id`,
    [v.practice, matterId, v.on, v.start, v.end, v.minutes, v.author, v.rate, v.source, v.sourceAction, createdBy],
  );
}

async function buildWorld(): Promise<World> {
  await q(`truncate table practices restart identity cascade`);
  const practiceId = await one(`insert into practices (name) values ('Γραφείο Α') returning id`);
  const otherPracticeId = await one(`insert into practices (name) values ('Γραφείο Β') returning id`);
  const mt = await person(practiceId, "Μαρία Θεοδωρίδου", "ΜΘ", 15000, "user", true);
  const np = await person(practiceId, "Νίκος Παπαδάκης", "ΝΠ", 11000);
  const tl = await person(practiceId, "Τίνα Λάμπρου", "ΤΛ", 9000);
  const associate = await person(practiceId, "Σοφία Καραγιάννη", "ΣΚ", 0, "external");
  const strangerAssociate = await person(practiceId, "Δημήτρης Αλεξίου", "ΔΑ", 0, "external");
  const otherMt = await person(otherPracticeId, "Ξένη Διαχειρίστρια", "ΞΔ", 9000, "user", true);
  const category = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [practiceId]);
  const otherCategory = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [otherPracticeId]);
  const client = await one(`insert into clients (practice_id, name, short_name, type, name_search, created_by) values ($1, 'Πελάτης ΑΕ', 'ΠΕΛ', 'legal', 'πελατης αε', $2) returning id`, [practiceId, mt]);
  const otherClient = await one(`insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Ξένος ΑΕ', 'legal', 'ξενος αε', $2) returning id`, [otherPracticeId, otherMt]);
  const m = await matter(practiceId, client, category, mt, "Φ-2026/001");
  const rated = await matter(practiceId, client, category, mt, "Φ-2026/002", "active", 18000);
  const archived = await matter(practiceId, client, category, mt, "Φ-2025/010", "archived");
  const otherMatter = await matter(otherPracticeId, otherClient, otherCategory, otherMt, "Φ-2026/001");
  await q(`insert into matter_people (practice_id, matter_id, person_id) values ($1, $2, $3)`, [practiceId, m, associate]);
  return { practiceId, otherPracticeId, mt, np, tl, associate, strangerAssociate, otherMt, matter: m, rated, archived, otherMatter };
}

let app: FastifyInstance | null = null;
let audit: Recorder;
let world: World;

async function start(logs?: { stream: Writable; level: string }): Promise<FastifyInstance> {
  audit = new Recorder();
  const people: Record<string, AuthContext> = {
    mt: { personId: world.mt, practiceId: world.practiceId, isAdmin: true, authUserId: "auth-mt" },
    np: { personId: world.np, practiceId: world.practiceId, isAdmin: false, authUserId: "auth-np" },
    tl: { personId: world.tl, practiceId: world.practiceId, isAdmin: false, authUserId: "auth-tl" },
    other: { personId: world.otherMt, practiceId: world.otherPracticeId, isAdmin: true, authUserId: "auth-other" },
  };
  app = await buildApp({
    audit,
    config: { LOG_LEVEL: (logs?.level ?? "silent") as "silent" },
    ...(logs ? { logStream: logs.stream } : {}),
    sessionResolver: async (request: FastifyRequest) => {
      const name = request.headers[HEADER];
      return typeof name === "string" ? (people[name] ?? null) : null;
    },
  });
  return app;
}

const as = (name: string) => ({ [HEADER]: name });
const post = (a: FastifyInstance, who: string, matterId: string, payload: Record<string, unknown>) =>
  a.inject({ method: "POST", url: `/matters/${matterId}/events`, headers: as(who), payload: { occurredOn: TODAY, kind: "note", note: NOTE, billable: true, ...payload } });
const patch = (a: FastifyInstance, who: string, id: string, payload: Record<string, unknown>) =>
  a.inject({ method: "PATCH", url: `/events/${id}`, headers: as(who), payload });
const del = (a: FastifyInstance, who: string, id: string) => a.inject({ method: "DELETE", url: `/events/${id}`, headers: as(who) });
const links = (n: number, tag: string) => Array.from({ length: n }, (_, i) => ({ url: `https://example.test/${tag}-${i + 1}` }));

beforeEach(async () => {
  world = await buildWorld();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("creating an entry", () => {
  it("answers 400 for an author who is unknown, of another practice or inactive, and stores nothing", async () => {
    const a = await start();
    await q(`update people set active = false where id = $1`, [world.tl]);
    for (const authorPersonId of ["99999999-9999-4999-8999-999999999999", world.otherMt, world.tl, world.strangerAssociate]) {
      expect((await post(a, "mt", world.matter, { authorPersonId })).statusCode, authorPersonId).toBe(400);
    }
    expect(await q(`select 1 from events`)).toHaveLength(0);
    // positive control: an active user and an associate of the matter are accepted
    expect((await post(a, "mt", world.matter, { authorPersonId: world.np })).statusCode).toBe(201);
    expect((await post(a, "mt", world.matter, { authorPersonId: world.associate })).statusCode).toBe(201);
  });

  it("stores the entry of a colleague as hers at her rate, created by the caller", async () => {
    const a = await start();
    const res = await post(a, "mt", world.matter, { authorPersonId: world.np, startTime: "09:00", endTime: "10:00" });
    expect(res.json().event).toMatchObject({ authorPersonId: world.np, rateCents: 11000, createdBy: world.mt, minutes: 60 });
  });

  it("answers 404 for a matter of another practice and for a caller of another practice", async () => {
    const a = await start();
    expect((await post(a, "mt", world.otherMatter, {})).statusCode).toBe(404);
    expect((await post(a, "other", world.matter, {})).statusCode).toBe(404);
    expect((await post(a, "mt", world.matter, {})).statusCode).toBe(201);
  });

  it("answers 409 on an archived matter and writes nothing, not even an audit row", async () => {
    const a = await start();
    const res = await post(a, "mt", world.archived, { nextStep: { title: "Βήμα", ownerPersonId: world.mt, dueOn: null } });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("matter.archived");
    expect(await q(`select 1 from events`)).toHaveLength(0);
    expect(await q(`select 1 from actions`)).toHaveLength(0);
    expect(audit.entries).toHaveLength(0);
  });

  it("refuses a time with seconds, so the timeline cursor (HH:mm) can never skip a row", async () => {
    const a = await start();
    expect((await post(a, "mt", world.matter, { startTime: "10:15:30", endTime: "10:45" })).statusCode).toBe(400);
    expect((await post(a, "mt", world.matter, { startTime: "10:15", endTime: "10:45:59" })).statusCode).toBe(400);
    expect(await q(`select 1 from events`)).toHaveLength(0);
  });

  it("dates an entry of last month with today's rate and keeps the rate when its date is edited", async () => {
    const a = await start();
    const created = await post(a, "mt", world.rated, { occurredOn: "2026-11-02", startTime: "09:00", endTime: "10:00" });
    const id = created.json().event.id as string;
    expect(created.json().event.rateCents).toBe(18000);
    await q(`update matters set rate_cents = 25000 where id = $1`, [world.rated]);
    await q(`update people set default_rate_cents = 21000 where id = $1`, [world.mt]);
    const edited = await patch(a, "mt", id, { occurredOn: "2026-12-01", startTime: "09:00", endTime: "11:00" });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({ occurredOn: "2026-12-01", minutes: 120, rateCents: 18000, amountCents: 36000 });
  });

  it("writes one audit row for the entry, one for a completed step and one for a next step, all without text", async () => {
    const a = await start();
    const open = await step(world.practiceId, world.matter, world.mt, "Στοιχεία βήματος");
    const res = await post(a, "mt", world.matter, {
      completeActionId: open,
      nextStep: { title: "Επόμενο βήμα κειμένου", ownerPersonId: world.np, dueOn: "2026-12-21" },
      links: links(2, "audit"),
    });
    expect(res.statusCode).toBe(201);
    expect(audit.entries.map((e) => [e.action, e.entityType])).toEqual([["create", "event"], ["complete", "action"], ["create", "action"]]);
    expect(audit.entries[0]?.meta).toEqual({ linkCount: 2 });
    expect(JSON.stringify(audit.entries)).not.toContain(NOTE);
    expect(JSON.stringify(audit.entries)).not.toContain("Επόμενο βήμα κειμένου");
  });

  it("rolls everything back when the audit write fails", async () => {
    const a = await start();
    const open = await step(world.practiceId, world.matter, world.mt, "Ανοιχτό");
    audit.failing = true;
    const res = await post(a, "mt", world.matter, { completeActionId: open, links: links(1, "x"), nextStep: { title: "Β", ownerPersonId: world.mt, dueOn: null } });
    expect(res.statusCode).toBe(500);
    expect(await q(`select 1 from events`)).toHaveLength(0);
    expect(await q(`select 1 from event_links`)).toHaveLength(0);
    expect(await q(`select status from actions`)).toEqual([{ status: "open" }]);
  });

  it("answers 404 for a step that does not exist and 409 for a step of another matter, with nothing written", async () => {
    const a = await start();
    const other = await step(world.practiceId, world.rated, world.mt, "Άλλου φακέλου");
    expect((await post(a, "mt", world.matter, { completeActionId: "99999999-9999-4999-8999-999999999999" })).statusCode).toBe(404);
    const res = await post(a, "mt", world.matter, { completeActionId: other, links: links(1, "y") });
    expect(res.statusCode).toBe(409);
    expect(await q(`select 1 from events`)).toHaveLength(0);
    expect(await q(`select 1 from event_links`)).toHaveLength(0);
    expect(await q(`select status from actions`)).toEqual([{ status: "open" }]);
  });

  it("keeps links in the order given and infers their kind", async () => {
    const a = await start();
    const urls = ["https://example.test/c", "https://www.dropbox.com/s/x", "message://%3Cid@mail%3E", "http://example.test/a", "https://example.test/b"];
    const res = await post(a, "mt", world.matter, { links: urls.map((url) => ({ url })) });
    expect(res.json().event.links.map((l: { url: string }) => l.url)).toEqual(urls);
    expect(res.json().event.links.map((l: { kind: string }) => l.kind)).toEqual(["other", "dropbox", "email", "other", "other"]);
  });
});

describe("who may edit or delete (SPEC 6.1)", () => {
  it("refuses a user who is neither the creator nor an admin, and accepts the creator and the admin", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    expect((await patch(a, "tl", id, { note: "ξένο" })).statusCode).toBe(403);
    expect((await del(a, "tl", id)).statusCode).toBe(403);
    expect(await q(`select note from events where id = $1`, [id])).toEqual([{ note: "αρχικό κείμενο" }]);
    expect((await patch(a, "np", id, { note: "δικό μου" })).statusCode).toBe(200);
    expect((await patch(a, "mt", id, { note: "της διαχειρίστριας" })).statusCode).toBe(200);
    expect((await del(a, "np", id)).statusCode).toBe(204);
  });

  it("goes by who created the entry, not by who is its author", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.mt, { author: world.np });
    expect((await patch(a, "np", id, { note: "ο συντάκτης δεν είναι ο δημιουργός" })).statusCode).toBe(403);
    expect((await patch(a, "mt", id, { note: "ο δημιουργός" })).statusCode).toBe(200);
  });

  it("answers 404 for an entry of another practice, whoever asks, and leaves it alone", async () => {
    const a = await start();
    const foreign = await eventRow(world, world.otherMatter, world.otherMt, { practice: world.otherPracticeId });
    expect(await q(`select practice_id from events where id = $1`, [foreign])).toEqual([{ practice_id: world.otherPracticeId }]);
    expect((await patch(a, "mt", foreign, { note: "όχι" })).statusCode).toBe(404);
    expect((await del(a, "mt", foreign)).statusCode).toBe(404);
    expect(await q(`select note from events where id = $1`, [foreign])).toEqual([{ note: "αρχικό κείμενο" }]);
    // positive control: the entry's own practice admin edits it
    expect((await patch(a, "other", foreign, { note: "ναι" })).statusCode).toBe(200);
    expect(await q(`select note from events where id = $1`, [foreign])).toEqual([{ note: "ναι" }]);
  });

  it("answers 409 on an archived matter to the creator, and 403 first to a user with no right to the entry", async () => {
    const a = await start();
    const id = await eventRow(world, world.archived, world.np);
    expect((await patch(a, "np", id, { note: "αρχειοθετημένο" })).json().code).toBe("matter.archived");
    expect((await del(a, "np", id)).statusCode).toBe(409);
    expect((await patch(a, "tl", id, { note: "x" })).statusCode).toBe(403);
    expect(await q(`select 1 from events where id = $1`, [id])).toHaveLength(1);
  });
});

describe("editing an entry", () => {
  it("lets only an admin send a rate, refusing the whole request otherwise", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    expect((await patch(a, "np", id, { rateCents: 100, note: "δεν θα μείνει" })).statusCode).toBe(403);
    expect((await patch(a, "tl", id, { rateCents: 100 })).statusCode).toBe(403);
    expect(await q(`select note, rate_cents from events where id = $1`, [id])).toEqual([{ note: "αρχικό κείμενο", rate_cents: 11000 }]);
    const ok = await patch(a, "mt", id, { rateCents: 9000 });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ rateCents: 9000, amountCents: 9000 });
  });

  it("never re-prices on any other edit, including billable and the times", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np, { start: "09:00", end: "10:00" });
    await q(`update people set default_rate_cents = 99000 where id = $1`, [world.np]);
    const res = await patch(a, "np", id, { billable: false, startTime: "09:00", endTime: "09:30", kind: "call" });
    expect(res.json()).toMatchObject({ rateCents: 11000, billable: false, minutes: 30, kind: "call" });
  });

  it("keeps an external associate's entry non-billable at rate 0 whatever is sent", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.mt, { author: world.associate, rate: 0, minutes: 30 });
    await q(`update events set billable = false where id = $1`, [id]);
    const res = await patch(a, "mt", id, { billable: true, rateCents: 5000 });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ billable: false, rateCents: 0 });
  });

  it("checks one time against the stored other time and refuses a half range", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np, { start: "10:00", end: "11:00" });
    expect((await patch(a, "np", id, { endTime: "09:00" })).statusCode).toBe(400);
    expect((await patch(a, "np", id, { startTime: null })).statusCode).toBe(400);
    expect((await patch(a, "np", id, { startTime: "10:30:15" })).statusCode).toBe(400);
    expect(await q(`select start_time::text as s, end_time::text as e, minutes from events where id = $1`, [id])).toEqual([{ s: "10:00:00", e: "11:00:00", minutes: 60 }]);
    const ok = await patch(a, "np", id, { endTime: "12:00" });
    expect(ok.json()).toMatchObject({ startTime: "10:00", endTime: "12:00", minutes: 120 });
    const cleared = await patch(a, "np", id, { startTime: null, endTime: null });
    expect(cleared.json()).toMatchObject({ startTime: null, endTime: null, minutes: 0 });
  });

  it("keeps the clicked minutes of a quick entry when its times are cleared and refuses a date that meets another quick entry", async () => {
    const a = await start();
    const s = await step(world.practiceId, world.matter, world.np, "Για κλικ");
    const day1 = await eventRow(world, world.matter, world.np, { source: "quick", sourceAction: s, minutes: 45, on: "2026-12-13" });
    await eventRow(world, world.matter, world.np, { source: "quick", sourceAction: s, minutes: 15, on: "2026-12-14" });
    expect((await patch(a, "np", day1, { occurredOn: "2026-12-14" })).statusCode).toBe(409);
    const res = await patch(a, "np", day1, { startTime: null, endTime: null, note: "χωρίς ώρες" });
    expect(res.json()).toMatchObject({ minutes: 45, note: "χωρίς ώρες" });
  });

  it("replaces the links, keeps their order, and answers 400 for a ninth-plus-three list or a javascript link", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    expect((await patch(a, "np", id, { links: links(11, "many") })).statusCode).toBe(400);
    expect((await patch(a, "np", id, { links: [{ url: "javascript:alert(1)" }] })).statusCode).toBe(400);
    const first = await patch(a, "np", id, { links: links(3, "one") });
    expect(first.json().links.map((l: { url: string }) => l.url)).toEqual(links(3, "one").map((l) => l.url));
    const second = await patch(a, "np", id, { links: links(2, "two") });
    expect(second.json().links).toHaveLength(2);
    expect(await q(`select 1 from event_links where event_id = $1`, [id])).toHaveLength(2);
    expect((await patch(a, "np", id, { links: [] })).json().links).toEqual([]);
  });

  it("writes an audit row with field names only, and none for a request that changes nothing", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    await patch(a, "np", id, { note: "ιδιωτικό νέο κείμενο", billable: false, links: links(1, "z") });
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({ action: "update", entityType: "event", entityId: id, matterId: world.matter });
    expect(audit.entries[0]?.meta).toEqual({ fields: ["note", "billable", "links"] });
    expect(JSON.stringify(audit.entries)).not.toContain("ιδιωτικό");
    audit.entries = [];
    expect((await patch(a, "np", id, {})).statusCode).toBe(200);
    expect(audit.entries).toHaveLength(0);
  });

  it("rolls the edit back when the audit write fails", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    audit.failing = true;
    expect((await patch(a, "np", id, { note: "δεν θα μείνει", links: links(2, "q") })).statusCode).toBe(500);
    expect(await q(`select note from events where id = $1`, [id])).toEqual([{ note: "αρχικό κείμενο" }]);
    expect(await q(`select 1 from event_links`)).toHaveLength(0);
  });
});

function captureLogs() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, done) {
      lines.push(String(chunk));
      done();
    },
  });
  return { stream, level: "debug", text: () => lines.join("")  };
}

describe("after-commit steps of the delete hooks", () => {
  it("runs no callback when the delete transaction fails, and keeps the entry", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    let callbacks = 0;
    a.eventDeleteHooks.add(async () => async () => void (callbacks += 1));
    audit.failing = true;
    expect((await del(a, "np", id)).statusCode).toBe(500);
    expect(callbacks).toBe(0);
    expect(await q(`select 1 from events where id = $1`, [id])).toHaveLength(1);
  });

  it("runs no callback when a later hook fails", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    let callbacks = 0;
    a.eventDeleteHooks.add(async () => async () => void (callbacks += 1));
    a.eventDeleteHooks.add(async () => {
      throw new Error("second hook failed");
    });
    expect((await del(a, "np", id)).statusCode).toBe(500);
    expect(callbacks).toBe(0);
    expect(await q(`select 1 from events where id = $1`, [id])).toHaveLength(1);
  });

  it("runs the callback once after the commit, when the row is already gone", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    const seen: boolean[] = [];
    a.eventDeleteHooks.add(async () => async () => {
      seen.push((await q(`select 1 from events where id = $1`, [id])).length === 0);
    });
    expect((await del(a, "np", id)).statusCode).toBe(204);
    expect(seen).toEqual([true]);
  });

  it("runs the second callback when the first throws, answers 204 and logs without sensitive text", async () => {
    const logs = captureLogs();
    const a = await start(logs);
    const id = await eventRow(world, world.matter, world.np);
    const ran: string[] = [];
    a.eventDeleteHooks.add(async () => async () => {
      ran.push("first");
      throw new Error("cannot remove /store/p/secret-key-Εμπιστευτικό.pdf");
    });
    a.eventDeleteHooks.add(async () => async () => void ran.push("second"));
    a.eventDeleteHooks.add(async () => undefined);
    expect((await del(a, "np", id)).statusCode).toBe(204);
    expect(ran).toEqual(["first", "second"]);
    expect(await q(`select 1 from events where id = $1`, [id])).toHaveLength(0);
    const text = logs.text();
    expect(text).toContain(id);
    expect(text).not.toContain("secret-key");
    expect(text).not.toContain("Εμπιστευτικό");
    expect(text).not.toContain("/store/");
  });

  it("still deletes with a hook that returns nothing", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    let calls = 0;
    a.eventDeleteHooks.add(async () => void (calls += 1));
    expect((await del(a, "np", id)).statusCode).toBe(204);
    expect(calls).toBe(1);
  });
});

describe("deleting an entry", () => {
  it("runs the registered hooks inside the transaction before the row goes, with the audit row already recorded", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    const seen: Array<{ id: string; rowStillThere: boolean; audited: number }> = [];
    a.eventDeleteHooks.add(async (tx, eventId) => {
      const rows = await tx.execute(sql`select 1 from events where id = ${eventId}`);
      seen.push({ id: eventId, rowStillThere: rows.rows.length === 1, audited: audit.entries.length });
    });
    expect((await del(a, "np", id)).statusCode).toBe(204);
    expect(seen).toEqual([{ id, rowStillThere: true, audited: 1 }]);
    expect(audit.entries[0]).toMatchObject({ action: "delete", entityType: "event", entityId: id });
    expect(await q(`select 1 from events where id = $1`, [id])).toHaveLength(0);
  });

  it("keeps the entry when a hook fails, and runs no hook for a refused delete", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    let calls = 0;
    a.eventDeleteHooks.add(async () => {
      calls += 1;
      throw new Error("storage down");
    });
    expect((await del(a, "tl", id)).statusCode).toBe(403);
    expect(calls).toBe(0);
    expect((await del(a, "np", id)).statusCode).toBe(500);
    expect(calls).toBe(1);
    expect(await q(`select 1 from events where id = $1`, [id])).toHaveLength(1);
  });

  it("runs no hook when the audit write fails", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    let calls = 0;
    a.eventDeleteHooks.add(async () => {
      calls += 1;
    });
    audit.failing = true;
    expect((await del(a, "np", id)).statusCode).toBe(500);
    expect(calls).toBe(0);
    expect(await q(`select 1 from events where id = $1`, [id])).toHaveLength(1);
  });

  it("removes the links with the entry", async () => {
    const a = await start();
    const created = await post(a, "np", world.matter, { links: links(3, "gone") });
    expect((await del(a, "np", created.json().event.id)).statusCode).toBe(204);
    expect(await q(`select 1 from event_links`)).toHaveLength(0);
  });
});

describe("requests that arrive at the same moment", () => {
  it("lets two replacements of the links run one after the other: the entry never holds more than ten", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    for (let round = 0; round < 3; round += 1) {
      const results = await Promise.all([
        patch(a, "np", id, { links: links(10, `a${round}`) }),
        patch(a, "mt", id, { links: links(10, `b${round}`) }),
        patch(a, "np", id, { links: links(7, `c${round}`) }),
      ]);
      expect(results.map((r) => r.statusCode)).toEqual([200, 200, 200]);
      const rows = await q<{ url: string }>(`select url from event_links where event_id = $1`, [id]);
      // exactly the list of one request, never a mix of two
      expect([10, 7]).toContain(rows.length);
      expect(new Set(rows.map((r) => /\/([abc])\d-/.exec(r.url)?.[1])).size).toBe(1);
    }
  });

  it("completes a step for one of two entries that name it: the other answers 409 and leaves no entry", async () => {
    const a = await start();
    const open = await step(world.practiceId, world.matter, world.mt, "Ένα βήμα");
    const results = await Promise.all(
      Array.from({ length: 4 }, (_, i) => post(a, i % 2 === 0 ? "mt" : "np", world.matter, { completeActionId: open, note: `σημείωση ${i}` })),
    );
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409, 409, 409]);
    expect(await q(`select 1 from events`)).toHaveLength(1);
    expect(audit.entries.filter((e) => e.action === "complete")).toHaveLength(1);
    expect(await q(`select status from actions where id = $1`, [open])).toEqual([{ status: "done" }]);
  });

  it("leaves either a deleted entry or an edited one when an edit and a delete race", async () => {
    const a = await start();
    for (let i = 0; i < 5; i += 1) {
      const id = await eventRow(world, world.matter, world.np);
      const [edit, removal] = await Promise.all([patch(a, "np", id, { note: `ν${i}`, links: links(2, `r${i}`) }), del(a, "np", id)]);
      expect(removal.statusCode).toBe(204);
      expect([200, 404]).toContain(edit.statusCode);
      expect(await q(`select 1 from events where id = $1`, [id])).toHaveLength(0);
      expect(await q(`select 1 from event_links where event_id = $1`, [id])).toHaveLength(0);
    }
  });
});

describe("the stored order of the links (event_links.position)", () => {
  const stored = (id: string) => q<{ url: string; position: number }>(`select url, position from event_links where event_id = $1 order by position, id`, [id]);
  const timelineUrls = async (a: FastifyInstance, id: string) => {
    const res = await a.inject({ method: "GET", url: `/matters/${world.matter}/events`, headers: as("mt") });
    return (res.json().events as Array<{ id: string; links: Array<{ url: string }> }>).find((e) => e.id === id)?.links.map((l) => l.url);
  };

  it("writes the positions 0, 1, 2 in the order sent at creation and again for the same links in another order, with one audit row", async () => {
    const a = await start();
    const [l1, l2, l3] = links(3, "o") as [{ url: string }, { url: string }, { url: string }];
    const id = (await post(a, "np", world.matter, { links: [l1, l2, l3] })).json().event.id as string;
    expect(await stored(id)).toEqual([l1, l2, l3].map((l, position) => ({ url: l.url, position })));
    audit.entries = [];
    const res = await patch(a, "np", id, { links: [l3, l1, l2] });
    expect(res.statusCode).toBe(200);
    expect(res.json().links.map((l: { url: string }) => l.url)).toEqual([l3.url, l1.url, l2.url]);
    expect(await stored(id)).toEqual([l3, l1, l2].map((l, position) => ({ url: l.url, position })));
    expect(audit.entries.map((e) => [e.action, e.meta?.fields])).toEqual([["update", ["links"]]]);
    expect(await timelineUrls(a, id)).toEqual([l3.url, l1.url, l2.url]);
  });

  it("accepts ten links and refuses eleven with 400, leaving the stored list as it was", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    expect((await patch(a, "np", id, { links: links(10, "ten") })).statusCode).toBe(200);
    const before = await stored(id);
    expect(before.map((r) => r.position)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect((await patch(a, "np", id, { links: links(11, "eleven") })).statusCode).toBe(400);
    expect(await stored(id)).toEqual(before);
  });

  it("leaves the links and their positions alone on a PATCH without links, and empties them on an empty list", async () => {
    const a = await start();
    const id = (await post(a, "np", world.matter, { links: links(2, "keep") })).json().event.id as string;
    const before = await stored(id);
    expect((await patch(a, "np", id, { note: "άλλη σημείωση" })).statusCode).toBe(200);
    expect(await stored(id)).toEqual(before);
    expect((await patch(a, "np", id, { links: [] })).statusCode).toBe(200);
    expect(await stored(id)).toEqual([]);
  });

  it("lists rows written by the previous code version (all at position 0) in the order of their ids", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    const ids = ["00000000-0000-4000-8000-00000000000b", "00000000-0000-4000-8000-00000000000a", "00000000-0000-4000-8000-00000000000c"];
    for (const linkId of ids) {
      await q(`insert into event_links (id, practice_id, event_id, url, kind) values ($1, $2, $3, $4, 'other')`, [linkId, world.practiceId, id, `https://example.test/${linkId.slice(-1)}`]);
    }
    expect(await timelineUrls(a, id)).toEqual(["https://example.test/a", "https://example.test/b", "https://example.test/c"]);
  });

  it("leaves one complete list with the positions 0 to n-1 when replacements of one entry race", async () => {
    const a = await start();
    const id = await eventRow(world, world.matter, world.np);
    const results = await Promise.all([
      patch(a, "np", id, { links: links(4, "p") }),
      patch(a, "mt", id, { links: links(6, "q") }),
      patch(a, "np", id, { links: links(5, "s") }),
    ]);
    expect(results.map((r) => r.statusCode)).toEqual([200, 200, 200]);
    const rows = await stored(id);
    expect(rows.map((r) => r.position)).toEqual(rows.map((_, i) => i));
    expect(new Set(rows.map((r) => /\/([pqs])-/.exec(r.url)?.[1])).size).toBe(1);
  });
});

describe("resolveRateCents", () => {
  it("takes the matter's rate, else the author's default, else 0 for an external", async () => {
    const a = await start();
    expect(await resolveRateCents(a.db, world.rated, world.np)).toBe(18000);
    expect(await resolveRateCents(a.db, world.matter, world.np)).toBe(11000);
    expect(await resolveRateCents(a.db, world.matter, world.associate)).toBe(0);
  });

  it("throws for a missing matter, a missing person and a person of another practice instead of pricing at 0", async () => {
    const a = await start();
    const unknown = "99999999-9999-4999-8999-999999999999";
    await expect(resolveRateCents(a.db, unknown, world.np)).rejects.toMatchObject({ status: 404 });
    await expect(resolveRateCents(a.db, world.matter, unknown)).rejects.toMatchObject({ status: 404 });
    await expect(resolveRateCents(a.db, world.matter, world.otherMt)).rejects.toMatchObject({ status: 404 });
    // scoped to a practice: the matter of another practice is not found, the own one is
    await expect(resolveRateCents(a.db, world.otherMatter, world.otherMt, world.practiceId)).rejects.toMatchObject({ status: 404 });
    expect(await resolveRateCents(a.db, world.otherMatter, world.otherMt, world.otherPracticeId)).toBe(9000);
  });
});
