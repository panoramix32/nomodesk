// Integration tests of the next step of a lookup client on the worker schema, fixtures in SQL: the earliest dated open
// step among the client's active matters (due date, then matter code), null for a client with only undated steps, with
// no matter or with only archived matters; never a step of another practice; one statement with its own LIMIT for all
// the clients of the answer. Also the empty lists of `MatterScope`, which read no row. Self-contained (src/ cannot import
// test/): its own pool on DATABASE_URL, which the integration setup points at the worker schema.
import { LookupResponse, normalizeGreek } from "@nomodesk/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import { mattersRepo } from "../matters/repo.js";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });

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
let practiceId = "";
let otherPracticeId = "";
let personId = "";
let otherPersonId = "";
let app: FastifyInstance;
const audit = new Recorder();
const ids: Record<string, string> = {};

async function client(practice: string, who: string, name: string): Promise<string> {
  return one(
    `insert into clients (practice_id, name, type, name_search, created_by) values ($1, $2, 'legal', $3, $4) returning id`,
    [practice, name, normalizeGreek(name), who],
  );
}
async function matter(practice: string, who: string, category: string, clientId: string, seq: number, status = "active"): Promise<string> {
  const code = `Φ-2026/${String(seq).padStart(3, "0")}`;
  return one(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, closed_on, created_by)
     values ($1, $2, $3, 2026, $4, $5, $6, $7, $8, $9, '2026-01-01', $10, $9) returning id`,
    [practice, clientId, code, seq, category, `Υπόθεση ${seq}`, `υποθεση ${seq}`, status, who, status === "archived" ? "2026-06-30" : null],
  );
}
async function step(practice: string, who: string, matterId: string, title: string, dueOn: string | null, done = false): Promise<string> {
  return one(
    `insert into actions (practice_id, matter_id, title, owner_person_id, due_on, status, done_at, done_by, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $4) returning id`,
    [practice, matterId, title, who, dueOn, done ? "done" : "open", done ? new Date() : null, done ? who : null],
  );
}

beforeAll(async () => {
  await q(`truncate table practices restart identity cascade`);
  practiceId = await one(`insert into practices (name) values ('Γραφείο βημάτων') returning id`);
  otherPracticeId = await one(`insert into practices (name) values ('Άλλο γραφείο') returning id`);
  personId = await one(
    `insert into people (practice_id, kind, full_name, initials, default_rate_cents, is_admin, active)
     values ($1, 'user', 'Μαρία Βημάτων', 'ΜΒ', 10000, true, true) returning id`,
    [practiceId],
  );
  otherPersonId = await one(
    `insert into people (practice_id, kind, full_name, initials, default_rate_cents, is_admin, active)
     values ($1, 'user', 'Ξένη Χρήστρια', 'ΞΧ', 10000, true, true) returning id`,
    [otherPracticeId],
  );
  const category = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [practiceId]);
  const otherCategory = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [otherPracticeId]);
  const own = (clientId: string, seq: number, status = "active") => matter(practiceId, personId, category, clientId, seq, status);
  const ownStep = (matterId: string, title: string, dueOn: string | null, done = false) => step(practiceId, personId, matterId, title, dueOn, done);

  // Βήματα Άλφα: the earliest dated open step of its active matters is on 002; an earlier archived or done step never counts.
  ids.alpha = await client(practiceId, personId, "Βήματα Άλφα");
  ids.m001 = await own(ids.alpha, 1);
  ids.m002 = await own(ids.alpha, 2);
  ids.m003 = await own(ids.alpha, 3, "archived");
  await ownStep(ids.m001, "Κατάθεση", "2026-12-20");
  ids.s002 = await ownStep(ids.m002, "Υπόμνημα", "2026-12-18");
  await ownStep(ids.m002, "Χωρίς ημερομηνία", null);
  await ownStep(ids.m002, "Ολοκληρωμένο", "2026-12-01", true);
  await ownStep(ids.m003, "Αρχειοθετημένο", "2026-12-02");
  // Βήματα Βήτα: only undated open steps.
  ids.beta = await client(practiceId, personId, "Βήματα Βήτα");
  await ownStep(await own(ids.beta, 10), "Αδιευκρίνιστο", null);
  // Βήματα Γάμμα: no matter at all.
  ids.gamma = await client(practiceId, personId, "Βήματα Γάμμα");
  // Βήματα Δέλτα: only archived matters, one with a dated open step.
  ids.delta = await client(practiceId, personId, "Βήματα Δέλτα");
  await ownStep(await own(ids.delta, 20, "archived"), "Παλιό", "2026-11-01");
  // Βήματα Έψιλον: two matters with a step on the same day; the lower code wins (005 before 006, whatever the insert order).
  ids.epsilon = await client(practiceId, personId, "Βήματα Έψιλον");
  ids.m006 = await own(ids.epsilon, 6);
  ids.m005 = await own(ids.epsilon, 5);
  await ownStep(ids.m006, "Έκτο", "2026-12-16");
  ids.s005 = await ownStep(ids.m005, "Πέμπτο", "2026-12-16");
  // A client of another practice with a dated open step.
  ids.foreign = await client(otherPracticeId, otherPersonId, "Βήματα Ξένου");
  await step(otherPracticeId, otherPersonId, await matter(otherPracticeId, otherPersonId, otherCategory, ids.foreign, 1), "Ξένο", "2026-12-01");

  app = await buildApp({
    config: { LOG_LEVEL: "silent" },
    audit,
    sessionResolver: async (request: FastifyRequest) =>
      request.headers[PERSON_HEADER] === "mb" ? { personId, practiceId, isAdmin: true, authUserId: `auth-${personId}` } : null,
  });
  await app.ready();
});

afterAll(async () => {
  await app?.close();
  await pool.end();
});

const lookup = async (text: string) => {
  const res = await app.inject({ method: "GET", url: `/lookup?q=${encodeURIComponent(text)}`, headers: { [PERSON_HEADER]: "mb" } });
  expect(res.statusCode).toBe(200);
  return LookupResponse.parse(res.json());
};

describe("the next step of a lookup client", () => {
  it("is the earliest dated open step of the client's active matters, the same step as that matter's own next step", async () => {
    const answer = await lookup("βήματα");
    const byId = new Map(answer.clients.map((c) => [c.id, c]));
    expect(byId.get(ids.alpha)?.nextStep).toMatchObject({ id: ids.s002, matterId: ids.m002, matterCode: "Φ-2026/002", dueOn: "2026-12-18" });
    expect(byId.get(ids.beta)?.nextStep, "only undated steps").toBeNull();
    expect(byId.get(ids.gamma)?.nextStep, "no matter").toBeNull();
    expect(byId.get(ids.delta)?.nextStep, "only archived matters").toBeNull();
    expect(byId.get(ids.epsilon)?.nextStep, "same day: the lower matter code").toMatchObject({ id: ids.s005, matterCode: "Φ-2026/005" });
    expect(byId.has(ids.foreign), "another practice's client is never listed").toBe(false);
  });

  it("resolves a tie of due dates by matter code on every run", async () => {
    for (let run = 0; run < 3; run += 1) {
      const steps = await mattersRepo.clientNextSteps(app.db, practiceId, [ids.epsilon]);
      expect(steps.map((s) => s.id)).toEqual([ids.s005]);
    }
  });

  it("never takes a step of another practice, even for a client id of that practice", async () => {
    expect(await mattersRepo.clientNextSteps(app.db, practiceId, [ids.foreign])).toEqual([]);
    expect(await mattersRepo.nextSteps(app.db, practiceId, { clientIds: [ids.foreign] })).toEqual([]);
    expect((await mattersRepo.clientNextSteps(app.db, otherPracticeId, [ids.foreign])).map((s) => s.clientId)).toEqual([ids.foreign]);
  });

  it("is read by one statement with its own LIMIT for all the clients of the answer", async () => {
    const client = app.db.$client;
    const original = client.query.bind(client);
    const seen: string[] = [];
    (client as unknown as { query: unknown }).query = (...args: unknown[]) => {
      const first = args[0];
      if (typeof first === "string") seen.push(first);
      else if (first && typeof first === "object" && "text" in first) seen.push((first as { text: string }).text);
      return (original as (...a: unknown[]) => unknown)(...args);
    };
    try {
      await lookup("βήματα");
    } finally {
      (client as unknown as { query: unknown }).query = original;
    }
    const perClient = seen.filter((text) => text.includes(`distinct on ("matters"."client_id")`));
    expect(perClient).toHaveLength(1);
    expect(perClient[0]).toMatch(/\blimit\b/i);
  });
});

describe("the matter scope by ids", () => {
  it("reads only the matters or the clients listed, and no row for an empty list", async () => {
    const byMatters = await mattersRepo.nextSteps(app.db, practiceId, { matterIds: [ids.m001, ids.m003] });
    expect(byMatters.map((s) => s.matterId)).toEqual([ids.m001]);
    const byClients = await mattersRepo.nextSteps(app.db, practiceId, { clientIds: [ids.alpha] });
    expect(byClients.map((s) => s.matterId).sort()).toEqual([ids.m001, ids.m002].sort());
    expect(await mattersRepo.nextSteps(app.db, practiceId, { matterIds: [] })).toEqual([]);
    expect(await mattersRepo.nextSteps(app.db, practiceId, { clientIds: [] })).toEqual([]);
    expect(await mattersRepo.lastEvents(app.db, practiceId, { matterIds: [] })).toEqual([]);
    expect(await mattersRepo.clientNextSteps(app.db, practiceId, [])).toEqual([]);
    expect((await mattersRepo.nextSteps(app.db, practiceId, {})).length, "no list: every active matter").toBeGreaterThan(2);
  });
});
