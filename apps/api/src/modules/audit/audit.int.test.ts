// Integration tests of the audit module on the worker schema: the Postgres recorder installed by the module (the app
// is built without an audit override), transactions and fail-closed inserts, the viewer's filters, practice scope and
// tie-stable paging, the per-client and per-actor reads, and the retention purge on the database clock.
// Self-contained (src/ cannot import test/): direct SQL goes through its own pool on DATABASE_URL, which the
// integration setup points at the worker schema.
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { withTransaction } from "../../db/client.js";
import { AppError } from "../../lib/problem.js";
import { PgAuditRecorder } from "./recorder.js";
import { auditRepo } from "./repo.js";
import { purgeAuditLog } from "./service.js";

interface Person {
  id: string;
  practiceId: string;
  isAdmin: boolean;
}
interface ListBody {
  entries: Array<{
    id: string;
    at: string;
    actorPersonId: string | null;
    actorName: string | null;
    clientId: string | null;
    meta: Record<string, unknown>;
  }>;
  nextCursor: string | null;
}

const CLIENT = "aaaaaaaa-0000-4000-8000-000000000001";
const OTHER_CLIENT = "aaaaaaaa-0000-4000-8000-000000000002";
const uuidOf = (n: number) => `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, "0")}`;

const PERSON_HEADER = "x-test-person";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
afterAll(async () => {
  await pool.end();
});

async function query<T>(text: string, params: unknown[] = []): Promise<T[]> {
  const { rows } = await pool.query(text, params);
  return rows as T[];
}

/** Practices and everything that references them (audit_log, people); TRUNCATE fires no row DELETE trigger. */
async function truncate(): Promise<void> {
  await query(`truncate table practices restart identity cascade`);
}

/** A fake session: the caller is the person named by the x-test-person header. */
function sessionsOf(people: Record<string, Person>) {
  return async (request: FastifyRequest) => {
    const name = request.headers[PERSON_HEADER];
    const person = typeof name === "string" ? people[name] : undefined;
    return person
      ? { personId: person.id, practiceId: person.practiceId, isAdmin: person.isAdmin, authUserId: `auth-${person.id}` }
      : null;
  };
}

async function insertPractice(): Promise<string> {
  const rows = await query<{ id: string }>(`insert into practices (name) values ('Γραφείο δοκιμής') returning id`);
  return (rows[0] as { id: string }).id;
}

async function insertPerson(practiceId: string, name: string, isAdmin: boolean): Promise<Person> {
  const rows = await query<{ id: string }>(
    `insert into people (practice_id, kind, full_name, initials, is_admin, active) values ($1, 'user', $2, 'ΑΒ', $3, true) returning id`,
    [practiceId, name, isAdmin],
  );
  return { id: (rows[0] as { id: string }).id, practiceId, isAdmin };
}

async function insertRows(
  practiceId: string,
  rows: Array<{ id: string; at: string; actor?: string | null; client?: string | null }>,
): Promise<void> {
  await query(
    `insert into audit_log (id, practice_id, at, actor_person_id, action, entity_type, client_id)
     select t.id, $1, t.at, t.actor, 'read', 'client', t.client
       from unnest($2::uuid[], $3::timestamptz[], $4::uuid[], $5::uuid[]) as t(id, at, actor, client)`,
    [practiceId, rows.map((r) => r.id), rows.map((r) => r.at), rows.map((r) => r.actor ?? null), rows.map((r) => r.client ?? null)],
  );
}

let app: FastifyInstance | null = null;
let practiceId: string;
let admin: Person;
let user: Person;

beforeEach(async () => {
  await truncate();
  practiceId = await insertPractice();
  admin = await insertPerson(practiceId, "Διαχειρίστρια Δοκιμής", true);
  user = await insertPerson(practiceId, "Χρήστης Δοκιμής", false);
});
afterEach(async () => {
  await app?.close();
  app = null;
});

async function appAs(): Promise<FastifyInstance> {
  app = await buildApp({ config: { LOG_LEVEL: "silent" }, sessionResolver: sessionsOf({ admin, user }) });
  await app.ready();
  return app;
}

async function list(api: FastifyInstance, qs: string): Promise<ListBody> {
  const res = await api.inject({ method: "GET", url: `/audit${qs}`, headers: { [PERSON_HEADER]: "admin" } });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as ListBody;
}

/** The fixture rows of a page, without the view rows that earlier GET /audit calls of the same test recorded. */
const fixtureIds = (body: ListBody) => body.entries.map((e) => e.id).filter((id) => id.startsWith("bbbbbbbb-"));

describe("audit module wiring", () => {
  it("installs the Postgres recorder and registers the daily retention job", async () => {
    const api = await appAs();
    expect(api.audit).toBeInstanceOf(PgAuditRecorder);
    expect(api.jobs.list().find((j) => j.name === "audit.retention")?.cron).toBe("10 3 * * *");
  });

  it("refuses to boot with a retention shorter than the delete trigger allows", async () => {
    await expect(buildApp({ config: { LOG_LEVEL: "silent", AUDIT_RETENTION_MONTHS: 12 } })).rejects.toThrow(
      /AUDIT_RETENTION_MONTHS/,
    );
  });
});

describe("Postgres recorder", () => {
  it("writes one row with ids, IP, request id and allow-listed meta only", async () => {
    const api = await appAs();
    await api.audit.record(api.db, {
      practiceId,
      actorPersonId: user.id,
      action: "update",
      entityType: "client",
      entityId: CLIENT,
      clientId: CLIENT,
      ip: "203.0.113.5",
      requestId: "req-1",
      meta: { fields: ["phone"], note: "a note that must not be stored" },
    });
    const rows = await query<Record<string, unknown>>(`select * from audit_log`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      practice_id: practiceId,
      actor_person_id: user.id,
      action: "update",
      entity_type: "client",
      entity_id: CLIENT,
      client_id: CLIENT,
      matter_id: null,
      ip: "203.0.113.5",
      request_id: "req-1",
      meta: { fields: ["phone"] },
    });
    expect(JSON.stringify(rows[0])).not.toContain("a note");
  });

  it("writes in the caller's transaction, so a rolled-back write leaves no audit row", async () => {
    const api = await appAs();
    await expect(
      withTransaction(api.db, async (tx) => {
        await api.audit.record(tx, { practiceId, actorPersonId: user.id, action: "create", entityType: "client" });
        throw new Error("the business write failed");
      }),
    ).rejects.toThrow("the business write failed");
    expect(await query(`select id from audit_log`)).toHaveLength(0);
  });

  it("throws 500 audit.unavailable when the insert fails, with the database error as cause", async () => {
    const api = await appAs();
    const unknownPractice = "cccccccc-0000-4000-8000-000000000001";
    const failing = api.audit.record(api.db, { practiceId: unknownPractice, actorPersonId: null, action: "view", entityType: "today" });
    await expect(failing).rejects.toBeInstanceOf(AppError);
    await expect(failing).rejects.toMatchObject({ status: 500, code: "audit.unavailable" });
    // The database error (a foreign-key violation) is kept on the cause chain for the error log.
    const codes: unknown[] = [];
    let link: unknown = await failing.catch((err: unknown) => err);
    while (link instanceof Error && codes.length < 5) {
      codes.push((link as Error & { code?: unknown }).code);
      link = link.cause;
    }
    expect(codes).toContain("23503");
  });

  it("fails the request with 500 and no data when the audit insert of a read fails", async () => {
    const api = await appAs();
    await query(`alter table audit_log add constraint t7_refuse_all check (false) not valid`);
    try {
      const res = await api.inject({ method: "GET", url: "/audit", headers: { [PERSON_HEADER]: "admin" } });
      expect(res.statusCode).toBe(500);
      expect(res.json()).toMatchObject({ code: "audit.unavailable" });
      expect(res.body).not.toContain("entries");
    } finally {
      await query(`alter table audit_log drop constraint t7_refuse_all`);
    }
  });
});

describe("GET /audit", () => {
  it("records the viewing itself as a view row after reading, so it is not in its own page", async () => {
    const api = await appAs();
    const body = await list(api, `?clientId=${CLIENT}`);
    expect(body.entries).toEqual([]);
    const rows = await query<Record<string, unknown>>(`select * from audit_log`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_person_id: admin.id,
      action: "view",
      entity_type: "audit",
      client_id: CLIENT,
      meta: { count: 0 },
    });
  });

  it("answers 403 to a user who is not an admin", async () => {
    const api = await appAs();
    const res = await api.inject({ method: "GET", url: "/audit", headers: { [PERSON_HEADER]: "user" } });
    expect(res.statusCode).toBe(403);
  });

  it("filters by actor and names the actor from the same practice", async () => {
    await insertRows(practiceId, [
      { id: uuidOf(1), at: "2026-12-10T10:00:00Z", actor: user.id, client: CLIENT },
      { id: uuidOf(2), at: "2026-12-10T11:00:00Z", actor: admin.id, client: CLIENT },
      { id: uuidOf(3), at: "2026-12-10T12:00:00Z", actor: null },
    ]);
    const api = await appAs();
    const byUser = await list(api, `?actorId=${user.id}`);
    expect(byUser.entries.map((e) => e.id)).toEqual([uuidOf(1)]);
    expect(byUser.entries[0]?.actorName).toBe("Χρήστης Δοκιμής");
    const all = await list(api, "");
    expect(all.entries.filter((e) => e.id.startsWith("bbbbbbbb-")).map((e) => [e.id, e.actorName])).toEqual([
      [uuidOf(3), null],
      [uuidOf(2), "Διαχειρίστρια Δοκιμής"],
      [uuidOf(1), "Χρήστης Δοκιμής"],
    ]);
  });

  it("filters by civil dates in Europe/Athens, both ends inclusive", async () => {
    // Athens is UTC+2 in December: 2026-12-10 runs from 2026-12-09T22:00Z to 2026-12-10T22:00Z.
    await insertRows(practiceId, [
      { id: uuidOf(1), at: "2026-12-09T21:59:59.999999Z" },
      { id: uuidOf(2), at: "2026-12-09T22:00:00Z" },
      { id: uuidOf(3), at: "2026-12-11T21:59:59.999999Z" },
      { id: uuidOf(4), at: "2026-12-11T22:00:00Z" },
    ]);
    const api = await appAs();
    const body = await list(api, "?from=2026-12-10&to=2026-12-11");
    expect(body.entries.map((e) => e.id)).toEqual([uuidOf(3), uuidOf(2)]);
    expect(fixtureIds(await list(api, "?from=2026-12-12"))).toEqual([uuidOf(4)]);
    expect(fixtureIds(await list(api, "?to=2026-12-09"))).toEqual([uuidOf(1)]);
  });

  it("never shows another practice's rows, even when filtered by that practice's client or actor", async () => {
    const otherPractice = await insertPractice();
    const stranger = await insertPerson(otherPractice, "Ξένος", true);
    await insertRows(otherPractice, [{ id: uuidOf(9), at: "2026-12-10T10:00:00Z", actor: stranger.id, client: OTHER_CLIENT }]);
    await insertRows(practiceId, [{ id: uuidOf(1), at: "2026-12-10T10:00:00Z", actor: stranger.id }]);
    const api = await appAs();
    expect((await list(api, `?clientId=${OTHER_CLIENT}`)).entries).toEqual([]);
    const byStranger = await list(api, `?actorId=${stranger.id}`);
    expect(byStranger.entries.map((e) => e.id)).toEqual([uuidOf(1)]);
    // The actor id of a foreign practice is never resolved to a name.
    expect(byStranger.entries[0]?.actorName).toBeNull();
  });

  it("pages without skipping or repeating rows when many share one timestamp or one millisecond", async () => {
    const rows = [
      // 150 rows on exactly the same microsecond.
      ...Array.from({ length: 150 }, (_, n) => ({ id: uuidOf(n), at: "2026-12-10T10:00:00.123456Z" })),
      // 60 rows inside one millisecond, one microsecond apart.
      ...Array.from({ length: 60 }, (_, n) => ({
        id: uuidOf(1000 + n),
        at: `2026-12-10T09:00:00.500${String(n).padStart(3, "0")}Z`,
      })),
    ];
    await insertRows(practiceId, rows);
    const api = await appAs();
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const body: ListBody = await list(api, cursor ? `?cursor=${encodeURIComponent(cursor)}` : "");
      seen.push(...body.entries.map((e) => e.id));
      cursor = body.nextCursor;
      pages += 1;
      expect(pages).toBeLessThan(10);
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toHaveLength(210);
    expect(new Set(seen).size).toBe(210);
    const tied = Array.from({ length: 150 }, (_, n) => uuidOf(n)).reverse();
    const withinMs = Array.from({ length: 60 }, (_, n) => uuidOf(1000 + n)).reverse();
    expect(seen).toEqual([...tied, ...withinMs]);
  });

  it("answers 400 to a tampered cursor", async () => {
    const api = await appAs();
    const res = await api.inject({
      method: "GET",
      url: "/audit?cursor=eyJhdCI6IjIwMjYiLCJpZCI6IngifQ",
      headers: { [PERSON_HEADER]: "admin" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: "pagination.invalid-cursor" });
  });
});

describe("audit repository reads for exports", () => {
  it("lists one client's rows and one actor's rows, newest first, inside the practice", async () => {
    const otherPractice = await insertPractice();
    await insertRows(otherPractice, [{ id: uuidOf(9), at: "2026-12-10T10:00:00Z", actor: user.id, client: CLIENT }]);
    await insertRows(practiceId, [
      { id: uuidOf(1), at: "2026-12-10T10:00:00Z", actor: user.id, client: CLIENT },
      { id: uuidOf(2), at: "2026-12-10T11:00:00Z", actor: admin.id, client: CLIENT },
      { id: uuidOf(3), at: "2026-12-10T12:00:00Z", actor: user.id, client: OTHER_CLIENT },
    ]);
    const api = await appAs();
    expect((await auditRepo.listForClient(api.db, practiceId, CLIENT)).map((r) => r.id)).toEqual([uuidOf(2), uuidOf(1)]);
    expect((await auditRepo.listForActor(api.db, practiceId, user.id)).map((r) => r.id)).toEqual([uuidOf(3), uuidOf(1)]);
  });
});

describe("retention purge", () => {
  it("deletes only rows older than the given months by the database clock and returns the count", async () => {
    const insertAged = async (id: string, interval: string) =>
      query(`insert into audit_log (id, practice_id, at, action, entity_type) values ($1, $2, now() - $3::interval, 'read', 'client')`, [
        id,
        practiceId,
        interval,
      ]);
    await insertAged(uuidOf(1), "37 months");
    await insertAged(uuidOf(2), "30 months");
    await insertAged(uuidOf(3), "25 months");
    await insertAged(uuidOf(4), "1 day");
    const api = await appAs();
    expect(await purgeAuditLog(api.db, 36)).toBe(1);
    expect(await purgeAuditLog(api.db, 24)).toBe(2);
    expect(await purgeAuditLog(api.db, 24)).toBe(0);
    expect((await query<{ id: string }>(`select id from audit_log`)).map((r) => r.id)).toEqual([uuidOf(4)]);
  });
});
