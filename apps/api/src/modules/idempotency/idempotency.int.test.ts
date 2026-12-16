// Integration tests of the Idempotency-Key on the worker schema, beside the acceptance tests: a second request that
// waits on the claim of a first one held open on another connection (it replays after COMMIT, runs as new after
// ROLLBACK), the same for the takeover of an expired key, a repeat after the entry was deleted (the key is unknown
// again and the present rules apply), the deferred trigger's skip of a row deleted in its own transaction, a header
// sent twice, and logs that never carry a key or the stored note. Self-contained (src/ cannot import test/).
import type { FastifyInstance, FastifyRequest, LightMyRequestResponse } from "fastify";
import { Writable } from "node:stream";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import type { AuthContext } from "../../lib/types.js";
import { IDEMPOTENCY_CLEANUP_JOB } from "./routes.js";
import { requestHash } from "./service.js";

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
  async record(_db: unknown, entry: AuditEntry): Promise<void> {
    this.entries.push(structuredClone(entry));
  }
}

const HEADER = "x-test-person";
const TODAY = "2026-12-14";
const NOTE = "Απόρρητη σημείωση που δεν γράφεται ποτέ σε αρχείο καταγραφής";
const keyOf = (label: string) => `${label}-0123456789abcdefghij`.slice(0, 24);

interface World {
  practiceId: string;
  mt: string;
  matter: string;
}

async function buildWorld(): Promise<World> {
  await q(`truncate table practices restart identity cascade`);
  const practiceId = await one(`insert into practices (name) values ('Γραφείο Α') returning id`);
  const mt = await one(
    `insert into people (practice_id, kind, full_name, initials, email, default_rate_cents, is_admin)
     values ($1, 'user', 'Μαρία Θεοδωρίδου', 'ΜΘ', 'mt@office.example.test', 15000, true) returning id`,
    [practiceId],
  );
  const category = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [practiceId]);
  const client = await one(`insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Πελάτης ΑΕ', 'legal', 'πελατης αε', $2) returning id`, [practiceId, mt]);
  const matter = await one(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, created_by)
     values ($1, $2, 'Φ-2026/001', 2026, 1, $3, 'Φάκελος', 'φακελος', 'active', $4, '2026-10-01', $4) returning id`,
    [practiceId, client, category, mt],
  );
  return { practiceId, mt, matter };
}

let stepNumber = 0;
async function openStep(w: World): Promise<string> {
  stepNumber += 1;
  return one(
    `insert into actions (practice_id, matter_id, title, owner_person_id, due_on, status, created_by)
     values ($1, $2, $3, $4, '2026-12-20', 'open', $4) returning id`,
    [w.practiceId, w.matter, `Βήμα ${stepNumber}`, w.mt],
  );
}

let app: FastifyInstance | null = null;
let audit: Recorder;
let world: World;

async function start(logs?: Writable): Promise<FastifyInstance> {
  audit = new Recorder();
  const people: Record<string, AuthContext> = {
    mt: { personId: world.mt, practiceId: world.practiceId, isAdmin: true, authUserId: "auth-mt" },
  };
  app = await buildApp({
    audit,
    config: { LOG_LEVEL: (logs ? "trace" : "silent") as "silent" },
    ...(logs ? { logStream: logs } : {}),
    sessionResolver: async (request: FastifyRequest) => {
      const name = request.headers[HEADER];
      return typeof name === "string" ? (people[name] ?? null) : null;
    },
  });
  return app;
}

const quick = (a: FastifyInstance, stepId: string, key?: string | string[], minutes = 15) =>
  a.inject({
    method: "POST",
    url: `/actions/${stepId}/quick-time`,
    headers: { [HEADER]: "mt", ...(key === undefined ? {} : { "idempotency-key": key }) },
    payload: { minutes },
  });
const entry = (a: FastifyInstance, matterId: string, key: string, payload: Record<string, unknown> = {}) =>
  a.inject({
    method: "POST",
    url: `/matters/${matterId}/events`,
    headers: { [HEADER]: "mt", "idempotency-key": key },
    payload: { occurredOn: TODAY, kind: "note", note: NOTE, billable: true, ...payload },
  });
const minutesOn = async (stepId: string) =>
  (await q<{ minutes: number }>(`select minutes from events where source = 'quick' and source_action_id = $1`, [stepId])).map((r) => r.minutes);
const stored = (key: string) =>
  q<{ request_hash: string; response_status: number | null; event_id: string | null; fresh: boolean }>(
    `select request_hash, response_status, event_id, created_at > now() - interval '1 minute' as fresh from idempotency_keys where key = $1`,
    [key],
  );

/** A connection of its own, outside the app's pool, to hold a transaction open while a request runs. */
async function holder(): Promise<{ client: pg.Client; pid: number }> {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const pid = Number((await client.query<{ pid: number }>(`select pg_backend_pid() as pid`)).rows[0]?.pid);
  return { client, pid };
}

/** Resolves once some backend waits on a lock that the connection `pid` holds (polled, bounded). */
async function blockedBy(pid: number): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const rows = await q<{ n: number }>(`select count(*)::int as n from pg_stat_activity where $1 = any (pg_blocking_pids(pid))`, [pid]);
    if ((rows[0]?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`no backend waited on a lock of ${pid}`);
}

/** An event to point a hand-made stored answer at. */
const anyEvent = (w: World) =>
  one(
    `insert into events (practice_id, matter_id, occurred_on, minutes, kind, note, author_person_id, created_by)
     values ($1, $2, $3, 0, 'note', 'άλλη καταχώριση', $4, $4) returning id`,
    [w.practiceId, w.matter, TODAY, w.mt],
  );

beforeEach(async () => {
  world = await buildWorld();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("two requests under one key on separate connections", () => {
  it("the second waits on the claim of the first and, once the first commits, is answered with its stored answer and writes nothing", async () => {
    const a = await start();
    const step = await openStep(world);
    const key = keyOf("wait-commit");
    const eventId = await anyEvent(world);
    const { client, pid } = await holder();
    try {
      await client.query("begin");
      await client.query(
        `insert into idempotency_keys (practice_id, person_id, route_key, key, request_hash) values ($1, $2, 'actionQuickTime', $3, $4)`,
        [world.practiceId, world.mt, key, requestHash("actionQuickTime", { actionId: step }, { minutes: 15 })],
      );
      const pending = quick(a, step, key);
      await blockedBy(pid);
      await client.query(
        `update idempotency_keys set response_status = 200, response_body = '{"answeredBy":"the first request"}'::jsonb, event_id = $2 where key = $1`,
        [key, eventId],
      );
      await client.query("commit");
      const res = await pending;
      expect(res.statusCode).toBe(200);
      expect(res.body, "the first request's stored answer, as stored").toBe('{"answeredBy":"the first request"}');
      expect(await minutesOn(step), "no quick entry was written").toEqual([]);
      expect(audit.entries.filter((e) => e.action === "quick_time"), "no audit row").toEqual([]);
    } finally {
      await client.end();
    }
  });

  it("the second runs as the first once the first rolls back", async () => {
    const a = await start();
    const step = await openStep(world);
    const key = keyOf("wait-rollback");
    const { client, pid } = await holder();
    try {
      await client.query("begin");
      await client.query(
        `insert into idempotency_keys (practice_id, person_id, route_key, key, request_hash) values ($1, $2, 'actionQuickTime', $3, $4)`,
        [world.practiceId, world.mt, key, requestHash("actionQuickTime", { actionId: step }, { minutes: 15 })],
      );
      const pending = quick(a, step, key);
      await blockedBy(pid);
      await client.query("rollback");
      const res = await pending;
      expect(res.statusCode).toBe(200);
      expect(res.json().minutes).toBe(15);
      expect(await minutesOn(step)).toEqual([15]);
      expect(await stored(key)).toMatchObject([{ response_status: 200, fresh: true }]);
    } finally {
      await client.end();
    }
  });
});

describe("two different keys on one step at the same moment", () => {
  it("both count, on the one quick entry of the step (the rule of wave 1 holds)", async () => {
    const a = await start();
    const step = await openStep(world);
    const [x, y] = await Promise.all([quick(a, step, keyOf("two-keys-x")), quick(a, step, keyOf("two-keys-y"))]);
    expect([x.statusCode, y.statusCode]).toEqual([200, 200]);
    expect([x.json().minutes, y.json().minutes].sort()).toEqual([15, 30]);
    expect(await minutesOn(step)).toEqual([30]);
    expect(audit.entries.filter((e) => e.action === "quick_time")).toHaveLength(2);
  });
});

describe("an expired key taken over while another request holds it", () => {
  async function agedKey(a: FastifyInstance, label: string) {
    const step = await openStep(world);
    const key = keyOf(label);
    expect((await quick(a, step, key)).statusCode).toBe(200);
    await q(`update idempotency_keys set created_at = now() - interval '25 hours' where key = $1`, [key]);
    return { step, key };
  }
  const takeOver = (client: pg.Client, key: string) =>
    client.query(
      `update idempotency_keys set created_at = now(), response_status = null, response_body = null, event_id = null
        where key = $1 and created_at < now() - interval '24 hours' returning id`,
      [key],
    );

  it("a request that meets the takeover of another waits, then replays the answer that one committed", async () => {
    const a = await start();
    const { step, key } = await agedKey(a, "expired-commit");
    const quickEntry = (await q<{ id: string }>(`select id from events where source_action_id = $1`, [step]))[0]?.id;
    const { client, pid } = await holder();
    try {
      await client.query("begin");
      expect((await takeOver(client, key)).rowCount, "the other connection holds the key").toBe(1);
      const pending = quick(a, step, key);
      await blockedBy(pid);
      await client.query(
        `update idempotency_keys set response_status = 200, response_body = '{"answeredBy":"the takeover"}'::jsonb, event_id = $2 where key = $1`,
        [key, quickEntry],
      );
      await client.query("commit");
      const res = await pending;
      expect(res.statusCode).toBe(200);
      expect(res.body).toBe('{"answeredBy":"the takeover"}');
      expect(await minutesOn(step), "the waiting request added nothing").toEqual([15]);
      expect(await stored(key)).toHaveLength(1);
    } finally {
      await client.end();
    }
  });

  it("a request that meets a takeover which rolls back takes the key over itself and runs as new", async () => {
    const a = await start();
    const { step, key } = await agedKey(a, "expired-rollback");
    const { client, pid } = await holder();
    try {
      await client.query("begin");
      expect((await takeOver(client, key)).rowCount).toBe(1);
      const pending = quick(a, step, key);
      await blockedBy(pid);
      await client.query("rollback");
      const res = await pending;
      expect(res.statusCode).toBe(200);
      expect(res.json().minutes, "15 stored 25 hours ago plus this request").toBe(30);
      expect(await minutesOn(step)).toEqual([30]);
      expect(await stored(key)).toMatchObject([{ response_status: 200, fresh: true }]);
    } finally {
      await client.end();
    }
  });
});

describe("a repeat after the entry was deleted", () => {
  it("finds the key unknown, creates the entry again, and on an archived matter answers 409 matter.archived storing nothing", async () => {
    const a = await start();
    const key = keyOf("after-delete");
    const first = await entry(a, world.matter, key);
    expect(first.statusCode).toBe(201);
    const firstId = first.json().event.id as string;
    expect(await stored(key)).toMatchObject([{ event_id: firstId }]);

    const deleted = await a.inject({ method: "DELETE", url: `/events/${firstId}`, headers: { [HEADER]: "mt" } });
    expect(deleted.statusCode).toBe(204);
    expect(await stored(key), "the stored answer went with its entry").toEqual([]);

    const again = await entry(a, world.matter, key);
    expect(again.statusCode, "the key is unknown again: a new write").toBe(201);
    const secondId = again.json().event.id as string;
    expect(secondId).not.toBe(firstId);

    expect((await a.inject({ method: "DELETE", url: `/events/${secondId}`, headers: { [HEADER]: "mt" } })).statusCode).toBe(204);
    await q(`update matters set status = 'archived', closed_on = '2026-12-14' where id = $1`, [world.matter]);
    const archived = await entry(a, world.matter, key);
    expect(archived.statusCode).toBe(409);
    expect(archived.json().code).toBe("matter.archived");
    expect(await stored(key), "a refused request stores nothing").toEqual([]);
  });

  it("replays the first answer when the entry was edited after its create", async () => {
    const a = await start();
    const key = keyOf("after-edit");
    const first = await entry(a, world.matter, key);
    const id = first.json().event.id as string;
    const edit = await a.inject({ method: "PATCH", url: `/events/${id}`, headers: { [HEADER]: "mt" }, payload: { note: "νέο κείμενο" } });
    expect(edit.statusCode).toBe(200);
    const replay = await entry(a, world.matter, key);
    expect(replay.statusCode).toBe(201);
    expect(replay.body, "the answer first sent").toBe(first.body);
    expect(replay.json().event.note).toBe(NOTE);
  });
});

describe("the deletion of the client", () => {
  it("removes the stored answers of its entries through the foreign keys, without a step of its own", async () => {
    const a = await start();
    const step = await openStep(world);
    expect((await entry(a, world.matter, keyOf("purge-entry"))).statusCode).toBe(201);
    expect((await quick(a, step, keyOf("purge-quick"))).statusCode).toBe(200);
    expect(await q(`select 1 from idempotency_keys`)).toHaveLength(2);
    const [client] = await q<{ id: string; name: string }>(`select id, name from clients`);
    const res = await a.inject({
      method: "DELETE",
      url: `/clients/${client?.id}`,
      headers: { [HEADER]: "mt" },
      payload: { confirmName: client?.name },
    });
    expect(res.statusCode).toBe(204);
    expect(await q(`select 1 from idempotency_keys`), "no stored answer, and no note in one, is left").toEqual([]);
  });
});

describe("the deferred completeness trigger", () => {
  it("passes a COMMIT whose incomplete row was deleted in the same transaction, directly or through its entry", async () => {
    const eventId = await anyEvent(world);
    const { client } = await holder();
    try {
      const insert = (key: string) =>
        client.query(
          `insert into idempotency_keys (practice_id, person_id, route_key, key, request_hash, event_id)
           values ($1, $2, 'eventCreate', $3, repeat('a', 64), $4)`,
          [world.practiceId, world.mt, key, eventId],
        );
      await client.query("begin");
      await insert(keyOf("deleted-row"));
      await client.query(`delete from idempotency_keys where key = $1`, [keyOf("deleted-row")]);
      await client.query("commit");

      await client.query("begin");
      await insert(keyOf("deleted-entry"));
      await client.query(`delete from events where id = $1`, [eventId]);
      await client.query("commit");
      expect(await q(`select 1 from idempotency_keys`)).toEqual([]);
    } finally {
      await client.end();
    }
  });
});

describe("the header on the two idempotent routes", () => {
  it("answers 400 idempotency.key-invalid for a header sent twice and writes nothing", async () => {
    const a = await start();
    const step = await openStep(world);
    const res: LightMyRequestResponse = await quick(a, step, [keyOf("twice-one"), keyOf("twice-two")]);
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("idempotency.key-invalid");
    expect(await minutesOn(step)).toEqual([]);
    expect(await q(`select 1 from idempotency_keys`)).toEqual([]);
  });

  it("is cleaned up by the job the module registers hourly at minute 40", async () => {
    const a = await start();
    expect(a.jobs.list().find((job) => job.name === IDEMPOTENCY_CLEANUP_JOB.name)?.cron).toBe("40 * * * *");
  });
});

describe("logs", () => {
  it("never carry a key, a request hash or the note of a stored answer, at any level", async () => {
    const chunks: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer | string, _encoding, callback) {
        chunks.push(chunk.toString());
        callback();
      },
    });
    const a = await start(stream);
    const key = keyOf("logs-key");
    expect((await entry(a, world.matter, key)).statusCode).toBe(201);
    expect((await entry(a, world.matter, key)).statusCode, "replay").toBe(201);
    expect((await entry(a, world.matter, key, { kind: "call" })).statusCode, "conflict").toBe(409);
    expect((await entry(a, world.matter, "x".repeat(65))).statusCode, "malformed").toBe(400);
    const hash = (await stored(key))[0]?.request_hash as string;
    const logs = chunks.join("");
    expect(logs.length, "the requests were logged").toBeGreaterThan(0);
    expect(logs).not.toContain(NOTE);
    expect(logs).not.toContain(key);
    expect(logs).not.toContain("x".repeat(65));
    expect(logs).not.toContain(hash);
  });
});
