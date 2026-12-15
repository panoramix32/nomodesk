// The app-wide JSON body parser over real module routes on the worker schema: a bodyless DELETE called with
// `Content-Type: application/json` and an empty body reaches its handler, a route that requires a body (POST /clients,
// wave 1) still answers 400 validation.failed for an empty one, and broken JSON keeps the house 400. Self-contained
// (src/ cannot import test/): its own pool on DATABASE_URL, which the integration setup points at the worker schema.
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import type { AuditEntry, AuditRecorder } from "../lib/audit.js";
import { createClock } from "../lib/clock.js";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
afterAll(async () => {
  await pool.end();
});

async function one(text: string, params: unknown[] = []): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(text, params);
  return (rows[0] as { id: string }).id;
}

class Recorder implements AuditRecorder {
  entries: AuditEntry[] = [];
  async record(_db: unknown, entry: AuditEntry): Promise<void> {
    this.entries.push(structuredClone(entry));
  }
}

let app: FastifyInstance | null = null;
let audit: Recorder;
let practiceId: string;
let personId: string;

beforeEach(async () => {
  await pool.query(`truncate table practices, auth_user restart identity cascade`);
  practiceId = await one(`insert into practices (name) values ('Γραφείο Α') returning id`);
  personId = await one(
    `insert into people (practice_id, kind, full_name, initials, email, is_admin) values ($1, 'user', 'Μαρία Τσακίρη', 'ΜΤ', 'mt@office.example.test', true) returning id`,
    [practiceId],
  );
  audit = new Recorder();
  app = await buildApp({
    audit,
    clock: createClock("2026-12-14T09:00:00+02:00"),
    config: { LOG_LEVEL: "silent", PUBLIC_API_URL: "https://api.example.test" },
    mailer: { enabled: false, send: async () => undefined },
    sessionResolver: async (_request: FastifyRequest) => ({
      personId,
      practiceId,
      isAdmin: true,
      authUserId: "auth-mt",
    }),
  });
});
afterEach(async () => {
  await app?.close();
  app = null;
});

const emptyJson = (method: "POST" | "DELETE", url: string, payload = "") =>
  (app as FastifyInstance).inject({ method, url, headers: { "content-type": "application/json" }, payload });

describe("JSON bodies on module routes", () => {
  it("lets DELETE /me/calendar-feed through with an empty JSON body and removes the feed", async () => {
    const created = await (app as FastifyInstance).inject({ method: "POST", url: "/me/calendar-feed" });
    expect(created.statusCode).toBe(201);
    audit.entries = [];

    const res = await emptyJson("DELETE", "/me/calendar-feed");
    expect(res.statusCode).toBe(204);
    expect(audit.entries).toEqual([expect.objectContaining({ action: "feed_revoke", entityType: "calendar_feed" })]);
    const status = await (app as FastifyInstance).inject({ method: "GET", url: "/me/calendar-feed" });
    expect(status.json()).toMatchObject({ active: false });
  });

  it("answers 400 validation.failed when POST /clients gets an empty JSON body, and creates nothing", async () => {
    const res = await emptyJson("POST", "/clients");
    expect(res.statusCode).toBe(400);
    expect(res.headers["content-type"]).toMatch(/^application\/problem\+json/);
    expect(res.json()).toMatchObject({ status: 400, code: "validation.failed" });
    const { rows } = await pool.query(`select id from clients`);
    expect(rows).toEqual([]);
    expect(audit.entries).toEqual([]);
  });

  it("answers broken or constructor-poisoned JSON on POST /clients with the house 400", async () => {
    for (const payload of ["{broken", '{"constructor":{"prototype":{"admin":true}}}']) {
      const res = await emptyJson("POST", "/clients", payload);
      expect(res.statusCode, payload).toBe(400);
      expect(res.json(), payload).toMatchObject({ code: "request.invalid" });
    }
  });
});
