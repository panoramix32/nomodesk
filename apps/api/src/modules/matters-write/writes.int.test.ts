// Integration tests of matter writes on the worker schema: the code sequence under concurrent opens, a rolled-back open,
// the matter of every chain step, named dates, the row lock that keeps writes off a matter while it is archived,
// rates and people, tenant isolation with a positive control for each refusal, and the audit rows. Self-contained
// (src/ cannot import test/): its own pool on DATABASE_URL and fake sessions chosen by header.
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import type { AuthContext } from "../../lib/types.js";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 6 });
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
async function n(text: string, params: unknown[] = []): Promise<number> {
  return Number((await q<{ n: string | number }>(text, params))[0]?.n ?? 0);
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
const DEATH = "Ημερομηνία θανάτου";

interface World {
  practiceId: string;
  otherPracticeId: string;
  mt: string;
  np: string;
  tl: string;
  associate: string;
  retired: string;
  otherMt: string;
  client: string;
  category: string;
  template: string;
  otherClient: string;
  otherMatter: string;
}

async function person(practiceId: string, name: string, initials: string, kind = "user", admin = false, active = true) {
  return one(
    `insert into people (practice_id, kind, full_name, initials, default_rate_cents, is_admin, active)
     values ($1, $2, $3, $4, 10000, $5, $6) returning id`,
    [practiceId, kind, name, initials, admin, active],
  );
}

async function buildWorld(): Promise<World> {
  await q(`truncate table practices restart identity cascade`);
  const practiceId = await one(`insert into practices (name) values ('Γραφείο Α') returning id`);
  const otherPracticeId = await one(`insert into practices (name) values ('Γραφείο Β') returning id`);
  const mt = await person(practiceId, "Μαρία Θεοδωρίδου", "ΜΘ", "user", true);
  const np = await person(practiceId, "Νίκος Παπαδάκης", "ΝΠ");
  const tl = await person(practiceId, "Τίνα Λάμπρου", "ΤΛ");
  const associate = await person(practiceId, "Σοφία Καραγιάννη", "ΣΚ", "external");
  const retired = await person(practiceId, "Παλαιός Συνεργάτης", "ΠΣ", "user", false, false);
  const otherMt = await person(otherPracticeId, "Ξένη Διαχειρίστρια", "ΞΔ", "user", true);
  const category = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Κληρονομικό', 'Αστικό', 1) returning id`, [practiceId]);
  const otherCategory = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Κληρονομικό', 'Αστικό', 1) returning id`, [otherPracticeId]);
  const template = await one(`insert into templates (practice_id, category_id, name) values ($1, $2, 'Πρότυπο δοκιμής') returning id`, [practiceId, category]);
  const anchor = await one(`insert into template_anchors (practice_id, template_id, label) values ($1, $2, $3) returning id`, [practiceId, template, DEATH]);
  await q(
    `insert into template_steps (practice_id, template_id, position, title, anchor_id, offset_value, offset_unit, owner_mode, owner_person_id, is_deadline) values
       ($1, $2, 1, 'Πρώτο βήμα', null, 3, 'days', 'lead', null, false),
       ($1, $2, 2, 'Προθεσμία δήλωσης', $3, 1, 'months', 'person', $4, true),
       ($1, $2, 3, 'Τρίτο βήμα', $3, 2, 'months', 'lead', null, false)`,
    [practiceId, template, anchor, tl],
  );
  const client = await one(`insert into clients (practice_id, name, short_name, type, name_search, created_by) values ($1, 'Πελάτης ΑΕ', 'ΠΕΛ', 'legal', 'πελατης αε', $2) returning id`, [practiceId, mt]);
  const otherClient = await one(`insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Ξένος ΑΕ', 'legal', 'ξενος αε', $2) returning id`, [otherPracticeId, otherMt]);
  const otherMatter = await one(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, lead_person_id, opened_on, created_by)
     values ($1, $2, 'Φ-2026/001', 2026, 1, $3, 'Ξένος φάκελος', 'ξενος φακελος', $4, '2026-10-01', $4) returning id`,
    [otherPracticeId, otherClient, otherCategory, otherMt],
  );
  return { practiceId, otherPracticeId, mt, np, tl, associate, retired, otherMt, client, category, template, otherClient, otherMatter };
}

let app: FastifyInstance | null = null;
let audit: Recorder;
let w: World;

async function start(fixedNow?: string): Promise<FastifyInstance> {
  audit = new Recorder();
  const people: Record<string, AuthContext> = {
    mt: { personId: w.mt, practiceId: w.practiceId, isAdmin: true, authUserId: "auth-mt" },
    np: { personId: w.np, practiceId: w.practiceId, isAdmin: false, authUserId: "auth-np" },
    other: { personId: w.otherMt, practiceId: w.otherPracticeId, isAdmin: true, authUserId: "auth-other" },
  };
  app = await buildApp({
    audit,
    config: { LOG_LEVEL: "silent", ...(fixedNow ? { FIXED_NOW: fixedNow } : {}) } as never,
    sessionResolver: async (request: FastifyRequest) => {
      const name = request.headers[HEADER];
      return typeof name === "string" ? (people[name] ?? null) : null;
    },
  });
  return app;
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const call = (a: FastifyInstance, who: string, method: Method, url: string, payload?: unknown) =>
  a.inject({ method, url, headers: { [HEADER]: who }, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });

const openBody = (over: Record<string, unknown> = {}) => ({
  clientId: w.client,
  categoryId: w.category,
  title: "Φάκελος δοκιμής",
  leadPersonId: w.mt,
  ...over,
});

async function openWithTemplate(a: FastifyInstance, over: Record<string, unknown> = {}) {
  const res = await call(a, "mt", "POST", "/matters", openBody({ templateId: w.template, ...over }));
  expect(res.statusCode).toBe(201);
  return res.json() as { matter: { id: string; code: string }; chain: { id: string; version: number; steps: Array<{ id: string; position: number; dueOn: string | null }> } };
}

/** Steps whose matter differs from the matter of their chain (must always be none). */
const strayChainSteps = () => n(`select count(*) as n from actions a join chains c on c.id = a.chain_id where a.matter_id <> c.matter_id`);

/** Waits until a backend of this database is blocked by the backend `holderPid` (bounded polling, no fixed sleep). */
async function waitForBlocked(holderPid: number, count: number): Promise<void> {
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const blocked = await n(`select count(*) as n from pg_stat_activity where $1 = any(pg_blocking_pids(pid))`, [holderPid]);
    if (blocked >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`expected ${count} backends blocked by ${holderPid}`);
}

beforeEach(async () => {
  w = await buildWorld();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("the matter code sequence", () => {
  it("gives two opens sent at once two consecutive, distinct codes and leaves the counter at the higher one", async () => {
    await q(`insert into matter_counters (practice_id, year, last_seq) values ($1, 2026, 41)`, [w.practiceId]);
    const a = await start();
    const results = await Promise.all([1, 2].map((i) => call(a, "mt", "POST", "/matters", openBody({ title: `Παράλληλος ${i}` }))));
    expect(results.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(results.map((r) => r.json().matter.code).sort()).toEqual(["Φ-2026/042", "Φ-2026/043"]);
    expect(await n(`select last_seq as n from matter_counters where practice_id = $1 and year = 2026`, [w.practiceId])).toBe(43);
  });

  it("creates the counter row of a new year once when its first matters are opened at the same moment", async () => {
    const a = await start("2027-01-04T10:00:00+02:00");
    const results = await Promise.all([1, 2, 3, 4].map((i) => call(a, "mt", "POST", "/matters", openBody({ title: `Νέο έτος ${i}` }))));
    expect(results.map((r) => r.statusCode)).toEqual([201, 201, 201, 201]);
    expect(results.map((r) => r.json().matter.code).sort()).toEqual(["Φ-2027/001", "Φ-2027/002", "Φ-2027/003", "Φ-2027/004"]);
    expect(await n(`select count(*) as n from matter_counters where practice_id = $1`, [w.practiceId])).toBe(1);
  });

  it("previews the next code without reserving it", async () => {
    await q(`insert into matter_counters (practice_id, year, last_seq) values ($1, 2026, 9)`, [w.practiceId]);
    const a = await start();
    expect((await call(a, "np", "GET", "/matters/next-code")).json()).toEqual({ code: "Φ-2026/010", year: 2026, seq: 10 });
    expect((await call(a, "np", "GET", "/matters/next-code")).json().code).toBe("Φ-2026/010");
    expect((await call(a, "other", "GET", "/matters/next-code")).json().code).toBe("Φ-2026/001");
    expect(audit.entries).toHaveLength(0);
  });

  it("gives the number back when the open fails: no matter, chain or step is left and the next open takes the same code", async () => {
    const a = await start();
    audit.failing = true;
    expect((await call(a, "mt", "POST", "/matters", openBody({ templateId: w.template }))).statusCode).toBe(500);
    expect(await n(`select count(*) as n from matters where practice_id = $1`, [w.practiceId])).toBe(0);
    expect(await n(`select count(*) as n from chains`)).toBe(0);
    expect(await n(`select count(*) as n from actions`)).toBe(0);
    expect(await n(`select count(*) as n from matter_counters where practice_id = $1`, [w.practiceId])).toBe(0);
    audit.failing = false;
    const opened = await openWithTemplate(a);
    expect(opened.matter.code).toBe("Φ-2026/001");
  });
});

describe("opening from a template", () => {
  it("stores the server's steps with their date snapshots, the lead and step owners as people, and one audit row", async () => {
    const a = await start();
    const opened = await openWithTemplate(a, { steps: [{ title: "από τον πελάτη" }], anchorDates: { [DEATH]: "2026-01-31" }, peopleIds: [w.associate] });
    expect(opened.chain.steps.map((s) => [s.position, s.dueOn])).toEqual([[1, "2026-12-17"], [2, "2026-02-28"], [3, "2026-03-31"]]);
    const rows = await q<{ due_source: string; anchor_label: string | null; offset_value: number; offset_unit: string }>(
      `select due_source, anchor_label, offset_value, offset_unit from actions where matter_id = $1 order by position`, [opened.matter.id],
    );
    expect(rows).toEqual([
      { due_source: "template", anchor_label: null, offset_value: 3, offset_unit: "days" },
      { due_source: "template", anchor_label: DEATH, offset_value: 1, offset_unit: "months" },
      { due_source: "template", anchor_label: DEATH, offset_value: 2, offset_unit: "months" },
    ]);
    expect(await n(`select count(*) as n from actions where title = 'από τον πελάτη'`)).toBe(0);
    const people = await q<{ person_id: string }>(`select person_id from matter_people where matter_id = $1`, [opened.matter.id]);
    expect(people.map((p) => p.person_id).sort()).toEqual([w.mt, w.tl, w.associate].sort());
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({ action: "create", entityType: "matter", entityId: opened.matter.id, clientId: w.client, matterId: opened.matter.id, meta: { stepCount: 3 } });
  });

  it("refuses an inactive or external lead, an inactive person and a template of another category with a field error", async () => {
    const otherCategory = await one(`insert into categories (practice_id, name, group_name) values ($1, 'Ενοχικό', 'Αστικό') returning id`, [w.practiceId]);
    const a = await start();
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ leadPersonId: w.retired }, "leadPersonId"],
      [{ leadPersonId: w.associate }, "leadPersonId"],
      [{ peopleIds: [w.retired] }, "peopleIds.0"],
      [{ templateId: w.template, categoryId: otherCategory }, "templateId"],
    ];
    for (const [over, path] of cases) {
      const res = await call(a, "mt", "POST", "/matters", openBody(over));
      expect(res.statusCode, path).toBe(400);
      expect(res.json().errors.map((e: { path: string }) => e.path)).toContain(path);
    }
    expect(await n(`select count(*) as n from matters where practice_id = $1`, [w.practiceId])).toBe(0);
    expect((await call(a, "mt", "POST", "/matters", openBody({ peopleIds: [w.associate] }))).statusCode).toBe(201);
  });

  it("answers 404 for a client, category or template of another practice, while the own ones open", async () => {
    const foreignTemplateCategory = await one(`insert into categories (practice_id, name, group_name) values ($1, 'Άλλο', 'Αστικό') returning id`, [w.otherPracticeId]);
    const foreignTemplate = await one(`insert into templates (practice_id, category_id, name) values ($1, $2, 'Ξένο πρότυπο') returning id`, [w.otherPracticeId, foreignTemplateCategory]);
    const a = await start();
    expect((await call(a, "mt", "POST", "/matters", openBody({ clientId: w.otherClient }))).statusCode).toBe(404);
    expect((await call(a, "mt", "POST", "/matters", openBody({ categoryId: foreignTemplateCategory }))).statusCode).toBe(404);
    expect((await call(a, "mt", "POST", "/matters", openBody({ templateId: foreignTemplate }))).statusCode).toBe(404);
    expect(await n(`select count(*) as n from matters where practice_id = $1`, [w.practiceId])).toBe(0);
    await openWithTemplate(a);
  });
});

describe("the matter of chain steps", () => {
  it("is the chain's matter after opening, after a chain edit and after adding a step", async () => {
    const a = await start();
    const opened = await openWithTemplate(a);
    expect(await strayChainSteps()).toBe(0);
    expect(await n(`select count(*) as n from actions where chain_id = $1 and matter_id = $2`, [opened.chain.id, opened.matter.id])).toBe(3);

    const steps = opened.chain.steps.map((s) => ({ id: s.id, title: `Βήμα ${s.position}`, ownerPersonId: w.mt, dueOn: s.dueOn, isDeadline: false }));
    const edited = await call(a, "mt", "PUT", `/matters/${opened.matter.id}/chains/${opened.chain.id}/steps`, {
      version: opened.chain.version,
      steps: [...steps, { title: "Πρόσθετο", ownerPersonId: w.np, dueOn: "2026-12-30", isDeadline: false }],
    });
    expect(edited.statusCode).toBe(200);
    expect(await strayChainSteps()).toBe(0);
    expect(await n(`select count(*) as n from actions where chain_id = $1 and matter_id = $2`, [opened.chain.id, opened.matter.id])).toBe(4);

    const added = await call(a, "mt", "POST", `/matters/${opened.matter.id}/actions`, { title: "Μεμονωμένο", ownerPersonId: w.np, dueOn: null });
    expect(added.statusCode).toBe(201);
    expect(await q(`select matter_id, chain_id from actions where id = $1`, [added.json().id])).toEqual([{ matter_id: opened.matter.id, chain_id: null }]);
    expect(await strayChainSteps()).toBe(0);
  });
});

describe("named dates", () => {
  it("recomputes open template steps from the date, empties them when it is cleared, and writes nothing when nothing changes", async () => {
    const a = await start();
    const opened = await openWithTemplate(a);
    const url = `/matters/${opened.matter.id}/anchor-dates`;
    const dues = async () =>
      (await q<{ due: string | null }>(`select due_on::text as due from actions where matter_id = $1 order by position`, [opened.matter.id])).map((r) => r.due);
    expect(await dues()).toEqual(["2026-12-17", null, null]);

    audit.entries = [];
    expect((await call(a, "np", "PUT", url, { anchorDates: { [DEATH]: "2026-01-31" } })).statusCode).toBe(200);
    expect(await dues()).toEqual(["2026-12-17", "2026-02-28", "2026-03-31"]);
    // A chain whose steps got new dates is a new version: a step edit drafted before it is stale.
    expect(await n(`select version as n from chains where id = $1`, [opened.chain.id])).toBe(opened.chain.version + 1);
    expect(audit.entries).toEqual([
      expect.objectContaining({ action: "update", entityType: "matter", entityId: opened.matter.id, meta: { fields: ["anchorDates"], count: 1, stepCount: 2 } }),
    ]);

    audit.entries = [];
    expect((await call(a, "np", "PUT", url, { anchorDates: { [DEATH]: "2026-01-31" } })).statusCode).toBe(200);
    expect(audit.entries).toHaveLength(0);

    expect((await call(a, "np", "PUT", url, { anchorDates: { [DEATH]: null } })).statusCode).toBe(200);
    expect(await dues()).toEqual(["2026-12-17", null, null]);
  });
});

describe("archiving and the matter row lock", () => {
  it("waits for a write in flight on the matter and then refuses because that write left an open step", async () => {
    const a = await start();
    const matter = (await openWithTemplate(a)).matter.id;
    await q(`update actions set status = 'done', done_at = now(), done_by = $2 where matter_id = $1`, [matter, w.mt]);

    const holder = await pool.connect();
    try {
      await holder.query("begin");
      const pid = Number((await holder.query(`select pg_backend_pid() as pid`)).rows[0].pid);
      await holder.query(`select id from matters where id = $1 for share`, [matter]);
      const archiving = call(a, "mt", "POST", `/matters/${matter}/archive`);
      await waitForBlocked(pid, 1);
      await holder.query(
        `insert into actions (practice_id, matter_id, title, owner_person_id, created_by) values ($1, $2, 'Βήμα εν πτήσει', $3, $3)`,
        [w.practiceId, matter, w.mt],
      );
      await holder.query("commit");
      const res = await archiving;
      expect(res.statusCode).toBe(409);
      expect(res.json().code).toBe("matter.has-open-steps");
    } finally {
      holder.release();
    }
    expect(await n(`select count(*) as n from matters where id = $1 and status = 'active'`, [matter])).toBe(1);
  });

  it("holds back a new step, a completion and quick time while the matter is being archived, then refuses them", async () => {
    const a = await start();
    const matter = (await openWithTemplate(a)).matter.id;
    const open = await one(`select id from actions where matter_id = $1 and position = 1`, [matter]);
    const holder = await pool.connect();
    let results: Array<{ statusCode: number; json(): { code: string } }> = [];
    try {
      await holder.query("begin");
      const pid = Number((await holder.query(`select pg_backend_pid() as pid`)).rows[0].pid);
      await holder.query(`select id from matters where id = $1 for update`, [matter]);
      const writes = Promise.all([
        call(a, "np", "POST", `/matters/${matter}/actions`, { title: "Νέο", ownerPersonId: w.np, dueOn: null }),
        call(a, "np", "POST", `/actions/${open}/complete`),
        call(a, "np", "POST", `/actions/${open}/quick-time`, { minutes: 15 }),
      ]);
      await waitForBlocked(pid, 3);
      await holder.query(`update actions set status = 'done' where matter_id = $1`, [matter]);
      await holder.query(`update matters set status = 'archived', closed_on = '2026-12-14' where id = $1`, [matter]);
      await holder.query("commit");
      results = await writes;
    } finally {
      holder.release();
    }
    expect(results.map((r) => [r.statusCode, r.json().code])).toEqual([
      [409, "matter.archived"],
      [409, "matter.archived"],
      [409, "matter.archived"],
    ]);
    expect(await n(`select count(*) as n from actions where matter_id = $1`, [matter])).toBe(3);
    expect(await n(`select count(*) as n from events`)).toBe(0);
  });

  it("archives with today's closing date, refuses a second archive, and reopens once with one audit row each", async () => {
    const a = await start();
    const matter = (await openWithTemplate(a)).matter.id;
    await q(`delete from actions where matter_id = $1`, [matter]);
    audit.entries = [];
    expect((await call(a, "np", "POST", `/matters/${matter}/archive`)).json().matter).toMatchObject({ status: "archived", closedOn: "2026-12-14" });
    const again = await call(a, "np", "POST", `/matters/${matter}/archive`);
    expect([again.statusCode, again.json().code]).toEqual([409, "matter.archived"]);
    const chain = await one(`select id from chains where matter_id = $1`, [matter]);
    for (const [method, url, payload] of [
      ["PATCH", `/matters/${matter}`, { title: "Άλλος" }],
      ["PUT", `/matters/${matter}/anchor-dates`, { anchorDates: { [DEATH]: "2026-07-14" } }],
      ["PUT", `/matters/${matter}/chains/${chain}/steps`, { version: 1, steps: [] }],
      ["POST", `/matters/${matter}/actions`, { title: "Βήμα", ownerPersonId: w.np, dueOn: null }],
    ] as Array<[Method, string, unknown]>) {
      const refused = await call(a, "mt", method, url, payload);
      expect([refused.statusCode, refused.json().code], url).toEqual([409, "matter.archived"]);
    }
    expect((await call(a, "np", "POST", `/matters/${matter}/reopen`)).json().matter).toMatchObject({ status: "active", closedOn: null });
    expect((await call(a, "np", "POST", `/matters/${matter}/reopen`)).statusCode).toBe(200);
    expect(audit.entries.map((e) => [e.action, e.entityType, e.entityId, e.meta])).toEqual([
      ["archive", "matter", matter, { fields: ["status", "closedOn"] }],
      ["reopen", "matter", matter, { fields: ["status", "closedOn"] }],
    ]);
  });
});

describe("editing a matter", () => {
  it("answers 403 to a non-admin rate before reading anything (even an unknown matter); the admin's rate never re-prices entries", async () => {
    const a = await start();
    const matter = (await openWithTemplate(a)).matter.id;
    const event = await one(
      `insert into events (practice_id, matter_id, occurred_on, minutes, kind, note, author_person_id, billable, rate_cents, source, created_by)
       values ($1, $2, '2026-12-10', 60, 'note', 'σημείωση', $3, true, 10000, 'composer', $3) returning id`,
      [w.practiceId, matter, w.np],
    );
    expect((await call(a, "np", "PATCH", `/matters/${matter}`, { rateCents: 30000 })).statusCode).toBe(403);
    expect((await call(a, "np", "PATCH", `/matters/${w.otherMatter}`, { rateCents: 30000 })).statusCode).toBe(403);
    expect((await call(a, "np", "PATCH", `/matters/${matter}`, { title: "Αλλαγή χωρίς ποσό" })).statusCode).toBe(200);
    const res = await call(a, "mt", "PATCH", `/matters/${matter}`, { rateCents: 30000 });
    expect(res.json().matter.rateCents).toBe(30000);
    expect(await n(`select rate_cents as n from events where id = $1`, [event])).toBe(10000);
    expect(audit.entries.at(-1)).toMatchObject({ action: "update", entityType: "matter", meta: { fields: ["rateCents"] } });
  });

  it("keeps the lead in the people list, accepts an inactive person already on the matter and refuses an inactive newcomer", async () => {
    const a = await start();
    const matter = (await openWithTemplate(a)).matter.id;
    await q(`insert into matter_people (practice_id, matter_id, person_id) values ($1, $2, $3)`, [w.practiceId, matter, w.retired]);
    const noLead = await call(a, "mt", "PATCH", `/matters/${matter}`, { peopleIds: [w.tl] });
    expect([noLead.statusCode, noLead.json().errors]).toEqual([400, [{ path: "peopleIds", code: "matter.lead-required" }]]);
    const newLeadMissing = await call(a, "mt", "PATCH", `/matters/${matter}`, { leadPersonId: w.np, peopleIds: [w.mt] });
    expect(newLeadMissing.statusCode).toBe(400);
    await q(`update people set active = false where id = $1`, [w.associate]);
    const inactiveNewcomer = await call(a, "mt", "PATCH", `/matters/${matter}`, { peopleIds: [w.mt, w.associate] });
    expect([inactiveNewcomer.statusCode, inactiveNewcomer.json().errors[0].path]).toEqual([400, "peopleIds.1"]);

    audit.entries = [];
    const ok = await call(a, "mt", "PATCH", `/matters/${matter}`, { peopleIds: [w.mt, w.retired, w.np], counterparty: "Αντίδικος" });
    expect(ok.statusCode).toBe(200);
    const ids = (await q<{ person_id: string }>(`select person_id from matter_people where matter_id = $1`, [matter])).map((r) => r.person_id);
    expect(ids.sort()).toEqual([w.mt, w.retired, w.np].sort());
    expect(audit.entries).toEqual([expect.objectContaining({ action: "update", meta: { fields: ["counterparty", "peopleIds"] } })]);
    expect(JSON.stringify(audit.entries)).not.toContain("Αντίδικος");

    const lead = await call(a, "mt", "PATCH", `/matters/${matter}`, { leadPersonId: w.tl });
    expect(lead.json().matter.leadPersonId).toBe(w.tl);
    expect(audit.entries.at(-1)).toMatchObject({ action: "update", meta: { fields: ["leadPersonId", "peopleIds"] } });
    expect(await n(`select count(*) as n from matter_people where matter_id = $1 and person_id = $2`, [matter, w.tl])).toBe(1);
  });
});

describe("tenant isolation of matter writes", () => {
  it("answers 404 for another practice's matter on every write route, while the own matter is written", async () => {
    const a = await start();
    const own = (await openWithTemplate(a)).matter.id;
    const routesFor = (id: string): Array<[Method, string, unknown]> => [
      ["PATCH", `/matters/${id}`, { title: "Δοκιμή" }],
      ["PUT", `/matters/${id}/anchor-dates`, { anchorDates: { [DEATH]: "2026-07-14" } }],
      ["POST", `/matters/${id}/actions`, { title: "Βήμα", ownerPersonId: w.mt, dueOn: null }],
      ["POST", `/matters/${id}/reopen`, undefined],
    ];
    for (const [method, url, payload] of routesFor(w.otherMatter)) {
      expect((await call(a, "mt", method, url, payload)).statusCode, url).toBe(404);
    }
    expect(await n(`select count(*) as n from actions where matter_id = $1`, [w.otherMatter])).toBe(0);
    expect(await n(`select count(*) as n from matter_anchor_dates where matter_id = $1`, [w.otherMatter])).toBe(0);
    for (const [method, url, payload] of routesFor(own)) {
      expect((await call(a, "mt", method, url, payload)).statusCode, url).toBeLessThan(300);
    }
  });
});

describe("opening a matter and the client row lock", () => {
  it("waits for a client deletion that holds the client row and then answers 404 without using a number", async () => {
    await q(`insert into matter_counters (practice_id, year, last_seq) values ($1, 2026, 5)`, [w.practiceId]);
    const a = await start();
    const deleter = await pool.connect();
    try {
      await deleter.query("begin");
      const pid = Number((await deleter.query(`select pg_backend_pid() as pid`)).rows[0].pid);
      await deleter.query(`select id from clients where id = $1 for update`, [w.client]);
      const opening = call(a, "mt", "POST", "/matters", openBody({ templateId: w.template }));
      await waitForBlocked(pid, 1);
      await deleter.query(`delete from clients where id = $1`, [w.client]);
      await deleter.query("commit");
      const res = await opening;
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe("not-found");
    } finally {
      deleter.release();
    }
    expect(await n(`select count(*) as n from matters where practice_id = $1`, [w.practiceId])).toBe(0);
    expect(await n(`select last_seq as n from matter_counters where practice_id = $1 and year = 2026`, [w.practiceId])).toBe(5);
    expect(audit.entries).toHaveLength(0);
  });

  it("opens once a client lock is released without a deletion", async () => {
    const a = await start();
    const holder = await pool.connect();
    try {
      await holder.query("begin");
      const pid = Number((await holder.query(`select pg_backend_pid() as pid`)).rows[0].pid);
      await holder.query(`select id from clients where id = $1 for update`, [w.client]);
      const opening = call(a, "mt", "POST", "/matters", openBody());
      await waitForBlocked(pid, 1);
      await holder.query("commit");
      expect((await opening).statusCode).toBe(201);
    } finally {
      holder.release();
    }
  });

  it("holds the client row shared until it commits, so a deletion that comes second waits and then meets the new matter", async () => {
    await q(`insert into matter_counters (practice_id, year, last_seq) values ($1, 2026, 7)`, [w.practiceId]);
    const a = await start();
    const counter = await pool.connect();
    const deleter = await pool.connect();
    try {
      // Hold the year's counter row, so the open stops after its client lock, at `allocateSeq`.
      await counter.query("begin");
      const counterPid = Number((await counter.query(`select pg_backend_pid() as pid`)).rows[0].pid);
      await counter.query(`select last_seq from matter_counters where practice_id = $1 and year = 2026 for update`, [w.practiceId]);
      const opening = call(a, "mt", "POST", "/matters", openBody({ templateId: w.template }));
      await waitForBlocked(counterPid, 1);

      // The open holds the client row: a deletion cannot take it now.
      await deleter.query("begin");
      const refused = await deleter.query(`select id from clients where id = $1 for update nowait`, [w.client]).then(
        () => null,
        (error: { code?: string }) => error.code ?? "unknown",
      );
      expect(refused, "lock_not_available").toBe("55P03");
      await deleter.query("rollback");

      // A deletion that waits for the client row gets it only after the open has committed, and then sees the matter.
      await deleter.query("begin");
      const deleterLock = deleter.query(`select id from clients where id = $1 for update`, [w.client]);
      await counter.query("commit");
      const res = await opening;
      expect(res.statusCode).toBe(201);
      await deleterLock;
      expect(Number((await deleter.query(`select count(*) as n from matters where client_id = $1`, [w.client])).rows[0].n)).toBe(1);
      await deleter.query("rollback");
    } finally {
      counter.release();
      deleter.release();
    }
    expect(await n(`select count(*) as n from matters where client_id = $1`, [w.client])).toBe(1);
  });

  it("does not wait for an invoice that share-locks the client, and an edit of the client queues behind the open without a deadlock", async () => {
    await q(`insert into matter_counters (practice_id, year, last_seq) values ($1, 2026, 11)`, [w.practiceId]);
    const a = await start();
    const invoice = await pool.connect();
    const counter = await pool.connect();
    try {
      // An invoice being recorded: the client row `for share` (finance), held open across the whole open.
      await invoice.query("begin");
      await invoice.query(`select id from clients where id = $1 for share`, [w.client]);
      expect((await call(a, "mt", "POST", "/matters", openBody({ title: "Δίπλα σε τιμολόγιο" }))).statusCode).toBe(201);
      await invoice.query("commit");

      // An open stopped after its client lock; an edit of the same client (client `for update`) waits for it.
      await counter.query("begin");
      const counterPid = Number((await counter.query(`select pg_backend_pid() as pid`)).rows[0].pid);
      await counter.query(`select last_seq from matter_counters where practice_id = $1 and year = 2026 for update`, [w.practiceId]);
      const opening = call(a, "mt", "POST", "/matters", openBody({ title: "Πριν από την αλλαγή" }));
      await waitForBlocked(counterPid, 1);
      const editing = call(a, "mt", "PATCH", `/clients/${w.client}`, { city: "Λάρισα" });
      const openerPid = Number(
        (await q<{ pid: number }>(`select pid from pg_stat_activity where $1 = any(pg_blocking_pids(pid))`, [counterPid]))[0]?.pid,
      );
      await waitForBlocked(openerPid, 1);
      await counter.query("commit");
      const [opened, edited] = await Promise.all([opening, editing]);
      expect(opened.statusCode).toBe(201);
      expect(edited.statusCode).toBe(200);
    } finally {
      invoice.release();
      counter.release();
    }
    expect(await n(`select count(*) as n from matters where client_id = $1`, [w.client])).toBe(2);
    expect(await n(`select count(*) as n from clients where id = $1 and city = 'Λάρισα'`, [w.client])).toBe(1);
  });
});
