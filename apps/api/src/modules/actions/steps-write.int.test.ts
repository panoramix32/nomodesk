// Integration tests of step writes on the worker schema: chain edits under concurrency (no mixed result), the version
// raised by an edit of one chain step, refusals of foreign, standalone, done and inactive references with a positive
// control, standalone steps, tenant isolation and the audit rows. Self-contained: its own pool on DATABASE_URL.
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import type { AuthContext } from "../../lib/types.js";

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

interface World {
  practiceId: string;
  mt: string;
  np: string;
  retired: string;
  otherMt: string;
  client: string;
  matter: string;
  otherMatterSamePractice: string;
  foreignMatter: string;
  chain: string;
  done: string;
  a: string;
  b: string;
  c: string;
  standalone: string;
  foreignChain: string;
  foreignChainStep: string;
  foreignPracticeStep: string;
}

async function buildWorld(): Promise<World> {
  await q(`truncate table practices restart identity cascade`);
  const practiceId = await one(`insert into practices (name) values ('Γραφείο Α') returning id`);
  const otherPracticeId = await one(`insert into practices (name) values ('Γραφείο Β') returning id`);
  const person = (p: string, name: string, initials: string, admin = false, active = true) =>
    one(`insert into people (practice_id, kind, full_name, initials, is_admin, active) values ($1, 'user', $2, $3, $4, $5) returning id`, [p, name, initials, admin, active]);
  const mt = await person(practiceId, "Μαρία Θεοδωρίδου", "ΜΘ", true);
  const np = await person(practiceId, "Νίκος Παπαδάκης", "ΝΠ");
  const retired = await person(practiceId, "Παλαιός Συνεργάτης", "ΠΣ", false, false);
  const otherMt = await person(otherPracticeId, "Ξένη Διαχειρίστρια", "ΞΔ", true);
  const category = await one(`insert into categories (practice_id, name, group_name) values ($1, 'Ενοχικό', 'Αστικό') returning id`, [practiceId]);
  const otherCategory = await one(`insert into categories (practice_id, name, group_name) values ($1, 'Ενοχικό', 'Αστικό') returning id`, [otherPracticeId]);
  const client = await one(`insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Πελάτης', 'legal', 'πελατης', $2) returning id`, [practiceId, mt]);
  const otherClient = await one(`insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Ξένος', 'legal', 'ξενος', $2) returning id`, [otherPracticeId, otherMt]);
  const matter = (p: string, c: string, cat: string, lead: string, code: string) =>
    one(
      `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, lead_person_id, opened_on, created_by)
       values ($1, $2, $3, 2026, $4, $5, 'Φάκελος', 'φακελος', $6, '2026-10-01', $6) returning id`,
      [p, c, code, Number(code.slice(-3)), cat, lead],
    );
  const m = await matter(practiceId, client, category, mt, "Φ-2026/001");
  const m2 = await matter(practiceId, client, category, mt, "Φ-2026/002");
  const foreignMatter = await matter(otherPracticeId, otherClient, otherCategory, otherMt, "Φ-2026/001");
  const chainOn = (p: string, matterId: string, version = 3) =>
    one(`insert into chains (practice_id, matter_id, name, version) values ($1, $2, 'Αλυσίδα', $3) returning id`, [p, matterId, version]);
  const stepOn = (p: string, matterId: string, chainId: string | null, position: number | null, title: string, owner: string, status = "open") =>
    one(
      `insert into actions (practice_id, matter_id, chain_id, position, title, owner_person_id, due_on, due_source, status, done_at, done_by, created_by)
       values ($1, $2, $3, $4, $5, $6, '2026-12-20', $7, $8, $9, $10, $6) returning id`,
      [p, matterId, chainId, position, title, owner, chainId ? "template" : "manual", status, status === "done" ? new Date() : null, status === "done" ? owner : null],
    );
  const chain = await chainOn(practiceId, m);
  const done = await stepOn(practiceId, m, chain, 1, "Έγινε", np, "done");
  const a = await stepOn(practiceId, m, chain, 2, "Α", np);
  const b = await stepOn(practiceId, m, chain, 3, "Β", np);
  const c = await stepOn(practiceId, m, chain, 4, "Γ", np);
  const standalone = await stepOn(practiceId, m, null, null, "Μεμονωμένο", np);
  const foreignChain = await chainOn(practiceId, m2);
  const foreignChainStep = await stepOn(practiceId, m2, foreignChain, 1, "Άλλου φακέλου", np);
  const foreignPracticeChain = await chainOn(otherPracticeId, foreignMatter);
  const foreignPracticeStep = await stepOn(otherPracticeId, foreignMatter, foreignPracticeChain, 1, "Ξένο", otherMt);
  return {
    practiceId, mt, np, retired, otherMt, client, matter: m, otherMatterSamePractice: m2, foreignMatter, chain, done, a, b, c, standalone,
    foreignChain, foreignChainStep, foreignPracticeStep,
  };
}

let app: FastifyInstance | null = null;
let audit: Recorder;
let w: World;

async function start(): Promise<FastifyInstance> {
  audit = new Recorder();
  const people: Record<string, AuthContext> = {
    mt: { personId: w.mt, practiceId: w.practiceId, isAdmin: true, authUserId: "auth-mt" },
    np: { personId: w.np, practiceId: w.practiceId, isAdmin: false, authUserId: "auth-np" },
  };
  app = await buildApp({
    audit,
    config: { LOG_LEVEL: "silent" } as never,
    sessionResolver: async (request: FastifyRequest) => {
      const name = request.headers[HEADER];
      return typeof name === "string" ? (people[name] ?? null) : null;
    },
  });
  return app;
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const call = (a: FastifyInstance, method: Method, url: string, payload?: unknown) =>
  a.inject({ method, url, headers: { [HEADER]: "np" }, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });

const item = (id: string | undefined, title: string, ownerPersonId = w.np) => ({ ...(id ? { id } : {}), title, ownerPersonId, dueOn: "2026-12-20", isDeadline: false });
const chainUrl = () => `/matters/${w.matter}/chains/${w.chain}/steps`;
const chainRows = () =>
  q<{ id: string; position: number; title: string; status: string }>(
    `select id, position, title, status from actions where chain_id = $1 order by position`, [w.chain],
  );

beforeEach(async () => {
  w = await buildWorld();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("chain edits at the same moment", () => {
  it("apply one list completely and refuse the other, never a mixture of the two", async () => {
    const a = await start();
    const reorder = [item(w.c, "Γ"), item(w.a, "Α"), item(w.b, "Β")];
    const shorten = [item(w.a, "Α νέος τίτλος"), item(undefined, "Νέο")];
    const results = await Promise.all([
      call(a, "PUT", chainUrl(), { version: 3, steps: reorder }),
      call(a, "PUT", chainUrl(), { version: 3, steps: shorten }),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const rows = await chainRows();
    const winner = results[0]?.statusCode === 200 ? "reorder" : "shorten";
    if (winner === "reorder") {
      expect(rows.map((r) => [r.position, r.title])).toEqual([[1, "Έγινε"], [2, "Γ"], [3, "Α"], [4, "Β"]]);
    } else {
      expect(rows.map((r) => [r.position, r.title])).toEqual([[1, "Έγινε"], [2, "Α νέος τίτλος"], [3, "Νέο"]]);
    }
    expect((await q<{ version: number }>(`select version from chains where id = $1`, [w.chain]))[0]?.version).toBe(4);
    expect(audit.entries).toHaveLength(1);
  });

  it("answers 409 chain.stale to a list drafted before an edit of one of the chain's steps", async () => {
    const a = await start();
    const edited = await call(a, "PATCH", `/actions/${w.b}`, { title: "Β διορθωμένο" });
    expect(edited.statusCode).toBe(200);
    expect((await q<{ version: number }>(`select version from chains where id = $1`, [w.chain]))[0]?.version).toBe(4);
    const stale = await call(a, "PUT", chainUrl(), { version: 3, steps: [item(w.a, "Α")] });
    expect([stale.statusCode, stale.json().code]).toEqual([409, "chain.stale"]);
    expect((await call(a, "PUT", chainUrl(), { version: 4, steps: [item(w.a, "Α")] })).statusCode).toBe(200);
  });
});

const callAs = (a: FastifyInstance, who: string, method: Method, url: string, payload?: unknown) =>
  a.inject({ method, url, headers: { [HEADER]: who }, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
const versionOf = async () => (await q<{ version: number }>(`select version from chains where id = $1`, [w.chain]))[0]?.version;

describe("a completion or reopening while a chain edit is drafted", () => {
  it("makes the draft stale when a colleague reopens a done step, so the reopened step is not deleted by the draft", async () => {
    const a = await start();
    const draftVersion = await versionOf();
    expect((await callAs(a, "mt", "POST", `/actions/${w.done}/reopen`)).statusCode).toBe(200);
    const res = await call(a, "PUT", chainUrl(), { version: draftVersion, steps: [item(w.a, "Α"), item(w.b, "Β"), item(w.c, "Γ")] });
    expect([res.statusCode, res.json().code]).toEqual([409, "chain.stale"]);
    expect(await q(`select status from actions where id = $1`, [w.done])).toEqual([{ status: "open" }]);
  });

  it("makes the draft stale when a colleague completes one of its steps", async () => {
    const a = await start();
    const draftVersion = await versionOf();
    expect((await callAs(a, "mt", "POST", `/actions/${w.b}/complete`)).statusCode).toBe(200);
    const res = await call(a, "PUT", chainUrl(), { version: draftVersion, steps: [item(w.a, "Α"), item(w.b, "Β"), item(w.c, "Γ")] });
    expect([res.statusCode, res.json().code]).toEqual([409, "chain.stale"]);
    expect(await q(`select status from actions where id = $1`, [w.b])).toEqual([{ status: "done" }]);
  });

  it("raises the version once per real change: a repeated completion or reopening and quick time leave it alone", async () => {
    const a = await start();
    const start0 = await versionOf();
    expect((await call(a, "POST", `/actions/${w.a}/complete`)).statusCode).toBe(200);
    expect((await call(a, "POST", `/actions/${w.a}/complete`)).statusCode).toBe(200);
    expect(await versionOf()).toBe((start0 ?? 0) + 1);
    expect((await call(a, "POST", `/actions/${w.a}/reopen`)).statusCode).toBe(200);
    expect((await call(a, "POST", `/actions/${w.a}/reopen`)).statusCode).toBe(200);
    expect(await versionOf()).toBe((start0 ?? 0) + 2);
    expect((await call(a, "POST", `/actions/${w.a}/quick-time`, { minutes: 15 })).statusCode).toBe(200);
    expect(await versionOf()).toBe((start0 ?? 0) + 2);
  });

  it("raises the version when an entry marks a chain step done", async () => {
    const a = await start();
    const draftVersion = await versionOf();
    const posted = await callAs(a, "mt", "POST", `/matters/${w.matter}/events`, {
      occurredOn: "2026-12-14", kind: "note", note: "Σημείωση", billable: true, completeActionId: w.c,
    });
    expect(posted.statusCode).toBe(201);
    expect(await versionOf()).toBe((draftVersion ?? 0) + 1);
  });

  it("never deadlocks a completion against a chain edit sent at the same moment, and every accepted change counts once", async () => {
    const a = await start();
    for (let round = 0; round < 15; round += 1) {
      const version = await versionOf();
      const [completed, edited] = await Promise.all([
        callAs(a, "mt", "POST", `/actions/${w.a}/complete`),
        call(a, "PUT", chainUrl(), { version, steps: [item(w.a, "Α"), item(w.b, `Β ${round}`), item(w.c, "Γ")] }),
      ]);
      expect(completed.statusCode, `round ${round}`).toBe(200);
      expect([200, 409], `round ${round}`).toContain(edited.statusCode);
      if (edited.statusCode === 409) expect(edited.json().code, `round ${round}`).toBe("chain.stale");
      const accepted = edited.statusCode === 200 ? 1 : 0;
      expect(await versionOf(), `round ${round}`).toBe((version ?? 0) + 1 + accepted);
      expect((await callAs(a, "mt", "POST", `/actions/${w.a}/reopen`)).statusCode).toBe(200);
    }
  });
});

describe("references in a chain edit", () => {
  it("refuses a step of another matter's chain, a standalone step, a done step, a repeated id and an inactive owner, and changes nothing", async () => {
    const a = await start();
    const before = await chainRows();
    const cases: Array<[unknown[], number, string]> = [
      [[item(w.foreignChainStep, "Χ")], 400, "chain.step-unknown"],
      [[item(w.standalone, "Χ")], 400, "chain.step-unknown"],
      [[item(w.foreignPracticeStep, "Χ")], 400, "chain.step-unknown"],
      [[item(w.a, "Α"), item(w.done, "Έγινε")], 409, "chain.step-done"],
      [[item(w.a, "Α"), item(w.a, "Α")], 400, "chain.step-duplicate"],
      [[item(undefined, "Νέο", w.retired)], 400, "person.unknown"],
      [[item(w.a, "Α", w.otherMt)], 400, "person.unknown"],
    ];
    for (const [steps, status, code] of cases) {
      const res = await call(a, "PUT", chainUrl(), { version: 3, steps });
      expect(res.statusCode, code).toBe(status);
      const body = res.json() as { code: string; errors?: Array<{ code: string }> };
      expect(body.errors?.[0]?.code ?? body.code, code).toBe(code);
    }
    expect(await chainRows()).toEqual(before);
    expect(audit.entries).toHaveLength(0);
    expect((await call(a, "PUT", chainUrl(), { version: 3, steps: [item(w.a, "Α"), item(undefined, "Νέο", w.mt)] })).statusCode).toBe(200);
  });

  it("answers 404 for a chain of another matter or practice, while the own chain is edited", async () => {
    const a = await start();
    expect((await call(a, "PUT", `/matters/${w.matter}/chains/${w.foreignChain}/steps`, { version: 3, steps: [] })).statusCode).toBe(404);
    expect((await call(a, "PUT", `/matters/${w.foreignMatter}/chains/${w.chain}/steps`, { version: 3, steps: [] })).statusCode).toBe(404);
    expect(await q(`select id from actions where chain_id = $1`, [w.foreignChain])).toHaveLength(1);
    const ok = await call(a, "PUT", chainUrl(), { version: 3, steps: [] });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().steps.map((s: { id: string }) => s.id)).toEqual([w.done]);
    expect(audit.entries).toEqual([
      expect.objectContaining({ action: "replace_steps", entityType: "chain", entityId: w.chain, clientId: w.client, matterId: w.matter, meta: { count: 0, addedCount: 0, removedCount: 3 } }),
    ]);
  });
});

describe("standalone steps", () => {
  it("creates, edits and deletes with one audit row each, field names only", async () => {
    const a = await start();
    const created = await call(a, "POST", `/matters/${w.matter}/actions`, { title: "Ενημέρωση πελάτη", howNote: " ", ownerPersonId: w.mt, dueOn: "2026-12-18" });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as string;
    expect(created.json()).toMatchObject({ howNote: null, dueSource: "manual", chainId: null, position: null });
    const edited = await call(a, "PATCH", `/actions/${id}`, { dueOn: "2026-12-19", title: "Ενημέρωση πελάτη" });
    expect(edited.json()).toMatchObject({ dueOn: "2026-12-19", dueSource: "manual" });
    const unchanged = await call(a, "PATCH", `/actions/${id}`, { dueOn: "2026-12-19" });
    expect(unchanged.statusCode).toBe(200);
    expect((await call(a, "DELETE", `/actions/${id}`)).statusCode).toBe(204);
    expect(audit.entries.map((e) => [e.action, e.entityType, e.entityId, e.matterId, e.meta ?? null])).toEqual([
      ["create", "action", id, w.matter, null],
      ["update", "action", id, w.matter, { fields: ["dueOn"] }],
      ["delete", "action", id, w.matter, null],
    ]);
    expect(JSON.stringify(audit.entries)).not.toContain("Ενημέρωση");
  });

  it("refuses an inactive owner and an edit of a completed step, while an open step is edited", async () => {
    const a = await start();
    const inactive = await call(a, "POST", `/matters/${w.matter}/actions`, { title: "Βήμα", ownerPersonId: w.retired, dueOn: null });
    expect([inactive.statusCode, inactive.json().errors]).toEqual([400, [{ path: "ownerPersonId", code: "person.unknown" }]]);
    const reassigned = await call(a, "PATCH", `/actions/${w.standalone}`, { ownerPersonId: w.retired });
    expect(reassigned.statusCode).toBe(400);
    const doneEdit = await call(a, "PATCH", `/actions/${w.done}`, { title: "Αλλαγή" });
    expect([doneEdit.statusCode, doneEdit.json().code]).toEqual([409, "action.done"]);
    expect((await call(a, "PATCH", `/actions/${w.standalone}`, { ownerPersonId: w.mt })).statusCode).toBe(200);
  });

  it("answers 404 for another practice's step or matter, while the own ones are written", async () => {
    const a = await start();
    expect((await call(a, "PATCH", `/actions/${w.foreignPracticeStep}`, { title: "Χ" })).statusCode).toBe(404);
    expect((await call(a, "DELETE", `/actions/${w.foreignPracticeStep}`)).statusCode).toBe(404);
    expect((await call(a, "POST", `/matters/${w.foreignMatter}/actions`, { title: "Χ", ownerPersonId: w.np, dueOn: null })).statusCode).toBe(404);
    expect(await q(`select title from actions where id = $1`, [w.foreignPracticeStep])).toEqual([{ title: "Ξένο" }]);
    expect((await call(a, "PATCH", `/actions/${w.standalone}`, { title: "Χ" })).statusCode).toBe(200);
    expect((await call(a, "DELETE", `/actions/${w.standalone}`)).statusCode).toBe(204);
  });

  it("rolls the write back when the audit insert fails", async () => {
    const a = await start();
    audit.failing = true;
    expect((await call(a, "POST", `/matters/${w.matter}/actions`, { title: "Βήμα", ownerPersonId: w.np, dueOn: null })).statusCode).toBe(500);
    expect((await call(a, "DELETE", `/actions/${w.standalone}`)).statusCode).toBe(500);
    expect((await call(a, "PUT", chainUrl(), { version: 3, steps: [] })).statusCode).toBe(500);
    expect(await q(`select count(*)::int as n from actions where matter_id = $1`, [w.matter])).toEqual([{ n: 5 }]);
    expect((await q<{ version: number }>(`select version from chains where id = $1`, [w.chain]))[0]?.version).toBe(3);
  });
});
