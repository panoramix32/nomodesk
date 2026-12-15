// A failing database call through the real app at level debug: the bound parameters, the values pg puts into `detail`
// and into its own message, and the SQL text never reach the log or the answer; the log still carries the request id,
// the error class, the SQLSTATE and the constraint name for the operator. Self-contained (src/ cannot import test/):
// its own pool on DATABASE_URL (the worker schema set by test/setup/db.ts).
import type { RouteDef } from "@nomodesk/shared";
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { Writable } from "node:stream";
import pg from "pg";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../app.js";
import type { AuditEntry, AuditRecorder } from "../lib/audit.js";
import { defineRoute } from "../lib/route.js";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
afterAll(async () => {
  await pool.end();
});

class Recorder implements AuditRecorder {
  readonly entries: AuditEntry[] = [];
  async record(_db: unknown, entry: AuditEntry): Promise<void> {
    this.entries.push(entry);
  }
}

function captureLogs() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb) {
      chunks.push(chunk.toString());
      cb();
    },
  });
  const text = () => chunks.join("");
  return {
    stream,
    text,
    records: () => text().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>),
  };
}

const NAME = "MARKER-NAME-ΑΛΦΑ";
const EMAIL = "marker@example.test";
const NOTE = "MARKER NOTE TEXT";
const CATEGORY = "MARKER-CAT-ΓΑΜΜΑ";
const NOT_A_UUID = "MARKER-UUID-ΒΗΤΑ";
const FORBIDDEN = ["MARKER", "marker@example", "ΑΛΦΑ", "ΓΑΜΜΑ", "ΒΗΤΑ", "NOTE TEXT", "no_such_table_logfix", "Failed query"];

const failing = (path: string) =>
  ({
    method: "GET",
    path,
    auth: "public",
    response: z.object({ ok: z.boolean() }),
    status: 200,
    responseKind: "json",
  }) as const satisfies RouteDef;

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function appWithFailingRoutes(stream: Writable): Promise<FastifyInstance> {
  const built = await buildApp({ modulesDir: false, audit: new Recorder(), logStream: stream, config: { LOG_LEVEL: "debug" } });
  defineRoute(built, failing("/__t/missing-table"), async () => {
    await built.db.execute(
      sql`select * from no_such_table_logfix where a = ${NAME} or b = ${EMAIL} or c = ${NOTE}`,
    );
    return { ok: true };
  });
  defineRoute(built, failing("/__t/duplicate"), async () => {
    const { rows } = await pool.query<{ id: string }>("insert into practices (name) values ('Γραφείο δοκιμής') returning id");
    const practiceId = (rows[0] as { id: string }).id;
    const insert = sql`insert into categories (practice_id, name, group_name) values (${practiceId}, ${CATEGORY}, 'g')`;
    await built.db.execute(insert);
    await built.db.execute(insert);
    return { ok: true };
  });
  defineRoute(built, failing("/__t/bad-uuid"), async () => {
    await built.db.execute(sql`select ${NOT_A_UUID}::uuid as id`);
    return { ok: true };
  });
  return built;
}

function expectNoMarkers(text: string): void {
  for (const term of FORBIDDEN) expect(text, `the log must not contain ${JSON.stringify(term)}`).not.toContain(term);
}

function failureLine(records: Array<Record<string, unknown>>, requestId: string): Record<string, unknown> {
  const line = records.find((r) => r.msg === "request failed" && r.requestId === requestId);
  expect(line, "the failure is logged with the request id").toBeDefined();
  return line as Record<string, unknown>;
}

function expectGenericProblem(res: { statusCode: number; body: string; headers: Record<string, unknown>; json(): unknown }) {
  expect(res.statusCode).toBe(500);
  expect(res.headers["content-type"]).toMatch(/^application\/problem\+json/);
  const body = res.json() as Record<string, unknown>;
  expect(body).toMatchObject({ status: 500, code: "internal" });
  expect(body.requestId).toBe(res.headers["x-request-id"]);
  expect(Object.keys(body).sort()).toEqual(["code", "requestId", "status", "title", "type"]);
  expect(res.body).not.toMatch(/select|insert|Failed query|params|MARKER|categories/i);
}

describe("database failures in the log", () => {
  it("a query on a missing table logs the class, the SQLSTATE and the request id, never the bound values or the SQL", async () => {
    const logs = captureLogs();
    app = await appWithFailingRoutes(logs.stream);
    const res = await app.inject({ method: "GET", url: "/__t/missing-table" });
    expectGenericProblem(res);

    expectNoMarkers(logs.text());
    const line = failureLine(logs.records(), res.json<{ requestId: string }>().requestId);
    const err = line.err as Record<string, unknown>;
    expect(err.type).toBe("DrizzleQueryError");
    expect(err).not.toHaveProperty("message");
    expect(err).not.toHaveProperty("query");
    expect(err).not.toHaveProperty("params");
    expect(err.cause).toMatchObject({ type: "DatabaseError", code: "42P01" });
    expect(line.route).toBe("/__t/missing-table");
    expect(String(err.stack)).toMatch(/^DrizzleQueryError\n\s+at /);
  });

  it("a unique violation logs the constraint name and 23505, never the duplicate value pg puts into detail", async () => {
    const logs = captureLogs();
    app = await appWithFailingRoutes(logs.stream);
    const res = await app.inject({ method: "GET", url: "/__t/duplicate" });
    expectGenericProblem(res);

    const text = logs.text();
    expectNoMarkers(text);
    expect(text).not.toContain("already exists");
    const line = failureLine(logs.records(), res.json<{ requestId: string }>().requestId);
    const err = line.err as Record<string, unknown>;
    expect(err.type).toBe("DrizzleQueryError");
    expect(err.cause).toMatchObject({
      type: "DatabaseError",
      code: "23505",
      constraint: "categories_practice_name_key",
      table: "categories",
    });
    expect(err.cause).not.toHaveProperty("detail");
    expect(err.cause).not.toHaveProperty("message");
  });

  it("a value pg copies into its own message (invalid uuid text) stays out of the log", async () => {
    const logs = captureLogs();
    app = await appWithFailingRoutes(logs.stream);
    const res = await app.inject({ method: "GET", url: "/__t/bad-uuid" });
    expectGenericProblem(res);

    expectNoMarkers(logs.text());
    expect(logs.text()).not.toContain("invalid input syntax");
    const line = failureLine(logs.records(), res.json<{ requestId: string }>().requestId);
    expect((line.err as Record<string, unknown>).cause).toMatchObject({ type: "DatabaseError", code: "22P02" });
  });
});

// A value whose lines look like stack frames: V8 puts the message (which carries the bound parameters) at the top of
// the stack, so a parameter line "    at …" must not survive as a frame.
const FRAME_LIKE = "Σημειώσεις\n    at court the client Papadopoulos LEAKREAL admitted the debt\u0000";
/** The same note without the NUL byte: a valid multi-line note that the shared text rule accepts. */
const FRAME_NOTE = FRAME_LIKE.replace("\u0000", "");
const FORGED = "x\n    at SECRET (/app/x.js:1:1)\n    at evil (/app/x.js:1:1) LEAKFORGED\n    at LEAKASYNC (file:///app/y.js:2:3)";
const FRAME_FORBIDDEN = ["LEAKREAL", "Papadopoulos", "court the client", "admitted", "SECRET", "LEAKFORGED", "LEAKASYNC", "/app/x.js", "/app/y.js"];

function expectNoFrameLeak(text: string): void {
  for (const term of FRAME_FORBIDDEN) expect(text, `the log must not contain ${JSON.stringify(term)}`).not.toContain(term);
}

describe("database failures whose values look like stack frames", () => {
  /** A practice with one admin and one active matter, written straight into the worker schema. */
  async function matterWorld(): Promise<{ practiceId: string; personId: string; matterId: string }> {
    const one = async (text: string, params: unknown[] = []) =>
      ((await pool.query<{ id: string }>(text, params)).rows[0] as { id: string }).id;
    const practiceId = await one("insert into practices (name) values ('Γραφείο ίχνους') returning id");
    const personId = await one(
      `insert into people (practice_id, kind, full_name, initials, email, default_rate_cents, is_admin)
       values ($1, 'user', 'Δοκιμή Ίχνους', 'ΔΙ', 'di@office.example.test', 15000, true) returning id`,
      [practiceId],
    );
    const category = await one(
      "insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id",
      [practiceId],
    );
    const client = await one(
      "insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Πελάτης ίχνους', 'legal', 'πελατης ιχνους', $2) returning id",
      [practiceId, personId],
    );
    const matterId = await one(
      `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, created_by)
       values ($1, $2, 'Φ-2026/901', 2026, 901, $3, 'Φάκελος', 'φακελος', 'active', $4, '2026-10-01', $4) returning id`,
      [practiceId, client, category, personId],
    );
    return { practiceId, personId, matterId };
  }

  async function appFor(world: { practiceId: string; personId: string }, stream: Writable): Promise<FastifyInstance> {
    return buildApp({
      audit: new Recorder(),
      logStream: stream,
      config: { LOG_LEVEL: "debug" },
      sessionResolver: async () => ({ personId: world.personId, practiceId: world.practiceId, isAdmin: true, authUserId: "auth-trace" }),
    });
  }

  it("a note with a frame-like line that the database copies into its error message, posted through the events route, leaves no part of the note in the log", async () => {
    const { practiceId, personId, matterId } = await matterWorld();
    // The shared text rule now refuses a NUL with 400 before any database call, so the failure is made by the database
    // itself: a trigger of this worker schema refuses the insert with SQLSTATE 22021 and puts the note into its message,
    // as Postgres did with the NUL byte. The note passes validation (line breaks are allowed in a note).
    await pool.query(`create or replace function logfix_refuse_note() returns trigger language plpgsql as $fn$
      begin
        raise exception using errcode = '22021', message = 'invalid byte sequence in note: ' || new.note;
      end
      $fn$`);
    await pool.query("drop trigger if exists logfix_refuse_note on events");
    await pool.query("create trigger logfix_refuse_note before insert on events for each row execute function logfix_refuse_note()");
    try {
      const logs = captureLogs();
      app = await appFor({ practiceId, personId }, logs.stream);
      const res = await app.inject({
        method: "POST",
        url: `/matters/${matterId}/events`,
        payload: { occurredOn: "2026-12-14", kind: "note", note: FRAME_NOTE, billable: true },
      });
      expect(res.statusCode).toBe(500);
      expectNoFrameLeak(logs.text());
      expectNoFrameLeak(res.body);
      const line = failureLine(logs.records(), res.json<{ requestId: string }>().requestId);
      expect(line.err).toMatchObject({ type: "DrizzleQueryError", cause: { type: "DatabaseError", code: "22021" } });
      expect(String((line.err as { stack?: unknown }).stack)).toMatch(/^DrizzleQueryError\n {4}at /);
    } finally {
      await pool.query("drop trigger if exists logfix_refuse_note on events");
      await pool.query("drop function if exists logfix_refuse_note()");
    }
  });

  it("the same note with a NUL byte answers 400 control-character on note and leaves no part of the note in the log", async () => {
    const world = await matterWorld();
    const logs = captureLogs();
    app = await appFor(world, logs.stream);
    const res = await app.inject({
      method: "POST",
      url: `/matters/${world.matterId}/events`,
      payload: { occurredOn: "2026-12-14", kind: "note", note: FRAME_LIKE, billable: true },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json<{ code: string; errors: unknown }>()).toMatchObject({
      code: "validation.failed",
      errors: [{ path: "note", code: "control-character" }],
    });
    expectNoFrameLeak(logs.text());
    expectNoFrameLeak(res.body);
  });

  it("a parameter with forged frame lines on a missing table and in a 22P02 value never reaches the log", async () => {
    const logs = captureLogs();
    const built = await buildApp({ modulesDir: false, audit: new Recorder(), logStream: logs.stream, config: { LOG_LEVEL: "debug" } });
    app = built;
    defineRoute(built, failing("/__t/forged-missing-table"), async () => {
      await built.db.execute(sql`insert into no_such_table_logfix (a, b) values (${FORGED}, ${FRAME_LIKE})`);
      return { ok: true };
    });
    defineRoute(built, failing("/__t/forged-uuid"), async () => {
      await built.db.execute(sql`select ${FORGED}::uuid as id`);
      return { ok: true };
    });
    const missing = await built.inject({ method: "GET", url: "/__t/forged-missing-table" });
    const uuid = await built.inject({ method: "GET", url: "/__t/forged-uuid" });
    expectGenericProblem(missing);
    expectGenericProblem(uuid);
    expectNoFrameLeak(logs.text());
    const line = failureLine(logs.records(), uuid.json<{ requestId: string }>().requestId);
    expect((line.err as Record<string, unknown>).cause).toMatchObject({ type: "DatabaseError", code: "22P02" });
  });
});
