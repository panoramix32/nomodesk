// Integration tests of the calendar-feed routes on the worker schema, with fixtures written in SQL: the answers of a dead
// token are indistinguishable (status, body and headers), the owner's practice bounds the content, an empty feed is a
// valid calendar, cache headers, a revocation of nothing, the unknown-token budget of an IP also stops a valid token, and
// the token reaches no log line. Self-contained (src/ cannot import test/): its own pool on DATABASE_URL, which the
// integration setup points at the worker schema.
import { Writable } from "node:stream";
import type { FastifyInstance, FastifyRequest, LightMyRequestResponse } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import { createClock } from "../../lib/clock.js";
import { FALLBACK_LOG_TEXT } from "./framework-errors.js";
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

const HEADER = "x-test-person";
const API = "https://api.example.test";
const WEB = "https://web.example.test";

interface World {
  practiceId: string;
  mt: string;
  np: string;
  matter: string;
  otherPerson: string;
  otherPracticeId: string;
  otherMatter: string;
}

async function person(practiceId: string, name: string, initials: string) {
  return one(
    `insert into people (practice_id, kind, full_name, initials, email, is_admin) values ($1, 'user', $2, $3, $4, false) returning id`,
    [practiceId, name, initials, `${initials.toLowerCase()}@office.example.test`],
  );
}
async function matter(practiceId: string, client: string, category: string, lead: string, code: string) {
  const [, year, seq] = /(\d{4})\/(\d+)$/.exec(code) as RegExpExecArray;
  return one(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, created_by)
     values ($1, $2, $3, $4, $5, $6, 'Φάκελος', 'φακελος', 'active', $7, '2026-10-01', $7) returning id`,
    [practiceId, client, code, Number(year), Number(seq), category, lead],
  );
}
async function step(practiceId: string, matterId: string, owner: string, title: string, due: string, isDeadline = false) {
  return one(
    `insert into actions (practice_id, matter_id, title, owner_person_id, due_on, is_deadline, created_by)
     values ($1, $2, $3, $4, $5, $6, $4) returning id`,
    [practiceId, matterId, title, owner, due, isDeadline],
  );
}
async function office(name: string) {
  const practiceId = await one(`insert into practices (name) values ($1) returning id`, [name]);
  const category = await one(
    `insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`,
    [practiceId],
  );
  return { practiceId, category };
}

async function buildWorld(): Promise<World> {
  await q(`truncate table practices restart identity cascade`);
  const a = await office("Γραφείο Α");
  const b = await office("Γραφείο Β");
  const mt = await person(a.practiceId, "Μαρία Θεοδωρίδου", "ΜΘ");
  const np = await person(a.practiceId, "Νίκος Παπαδάκης", "ΝΠ");
  const otherPerson = await person(b.practiceId, "Ξένος Χρήστης", "ΞΧ");
  const client = await one(
    `insert into clients (practice_id, name, short_name, type, name_search, created_by) values ($1, 'Πελάτης ΑΕ', 'ΠΕΛ', 'legal', 'πελατης αε', $2) returning id`,
    [a.practiceId, mt],
  );
  const otherClient = await one(
    `insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Ξένος ΑΕ', 'legal', 'ξενος αε', $2) returning id`,
    [b.practiceId, otherPerson],
  );
  return {
    practiceId: a.practiceId,
    mt,
    np,
    matter: await matter(a.practiceId, client, a.category, mt, "Φ-2026/001"),
    otherPerson,
    otherPracticeId: b.practiceId,
    otherMatter: await matter(b.practiceId, otherClient, b.category, otherPerson, "Φ-2026/001"),
  };
}

let app: FastifyInstance | null = null;
let audit: Recorder;
let world: World;
let logText = "";

async function start(): Promise<FastifyInstance> {
  audit = new Recorder();
  logText = "";
  const people: Record<string, AuthContext> = {
    mt: { personId: world.mt, practiceId: world.practiceId, isAdmin: true, authUserId: "auth-mt" },
    other: { personId: world.otherPerson, practiceId: world.otherPracticeId, isAdmin: true, authUserId: "auth-other" },
  };
  const logStream = new Writable({
    write(chunk: Buffer, _enc, done) {
      logText += chunk.toString("utf8");
      done();
    },
  });
  app = await buildApp({
    audit,
    clock: createClock("2026-12-14T09:00:00+02:00"),
    config: { LOG_LEVEL: "debug", PUBLIC_API_URL: API, PUBLIC_WEB_URL: WEB },
    logStream,
    sessionResolver: async (request: FastifyRequest) => {
      const name = request.headers[HEADER];
      return typeof name === "string" ? (people[name] ?? null) : null;
    },
  });
  return app;
}

const as = (name: string) => ({ [HEADER]: name });

async function create(a: FastifyInstance, who = "mt") {
  const res = await a.inject({ method: "POST", url: "/me/calendar-feed", headers: as(who) });
  expect(res.statusCode).toBe(201);
  const { url } = res.json() as { url: string };
  return { res, url, path: new URL(url).pathname, token: /\/ical\/([^/]+)\//.exec(url)?.[1] as string };
}

const fetchFeed = (a: FastifyInstance, path: string, remoteAddress = "203.0.113.9") =>
  a.inject({ method: "GET", url: path, remoteAddress });

/** Headers of an answer without the ones that differ on every request. */
function stableHeaders(res: LightMyRequestResponse): Record<string, unknown> {
  const { date: _date, "x-request-id": _requestId, ...rest } = res.headers;
  return rest;
}
function bodyWithoutRequestId(res: LightMyRequestResponse): unknown {
  const { requestId: _requestId, ...rest } = res.json() as Record<string, unknown>;
  return rest;
}

const events = (body: string) => body.split("\r\n").filter((l) => l === "BEGIN:VEVENT").length;

beforeEach(async () => {
  world = await buildWorld();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("dead tokens", () => {
  it("answer a revoked, a replaced, an unknown, a %2F and an inactive owner's token with the same status, body and headers", async () => {
    const a = await start();
    const first = await create(a);
    expect((await a.inject({ method: "DELETE", url: "/me/calendar-feed", headers: as("mt") })).statusCode).toBe(204);
    const reference = await fetchFeed(a, first.path);
    expect(reference.statusCode).toBe(404);

    const replaced = await create(a);
    const current = await create(a);
    const answers = [
      await fetchFeed(a, replaced.path),
      await fetchFeed(a, `/ical/${"Qk3-".repeat(11)}/nomodesk.ics`),
      await fetchFeed(a, "/ical/ab%2Fcd/nomodesk.ics"),
      await fetchFeed(a, "/ical/x/nomodesk.ics"),
    ];
    await q(`update people set active = false where id = $1`, [world.mt]);
    answers.push(await fetchFeed(a, current.path));
    for (const res of answers) {
      expect(res.statusCode).toBe(404);
      expect(bodyWithoutRequestId(res)).toEqual(bodyWithoutRequestId(reference));
      expect(stableHeaders(res)).toEqual(stableHeaders(reference));
    }
    expect(reference.headers["cache-control"]).toBeUndefined();
  });
});

describe("content", () => {
  it("is a valid calendar without events when the owner has nothing dated", async () => {
    const a = await start();
    const feed = await create(a);
    const res = await fetchFeed(a, feed.path);
    expect(res.statusCode).toBe(200);
    expect(res.body.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(res.body.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(events(res.body)).toBe(0);
    expect(audit.entries.at(-1)).toMatchObject({ action: "feed_read", meta: { count: 0 } });
  });

  it("holds the owner's steps and the practice's deadlines, never another practice's, and the window ends are included", async () => {
    const a = await start();
    const mine = await step(world.practiceId, world.matter, world.mt, "Δικό μου", "2026-11-14");
    const lastDay = await step(world.practiceId, world.matter, world.mt, "Τελευταία ημέρα", "2027-12-14");
    const deadline = await step(world.practiceId, world.matter, world.np, "Προθεσμία συναδέλφου", "2026-12-20", true);
    const before = await step(world.practiceId, world.matter, world.mt, "Πριν το παράθυρο", "2026-11-13");
    const after = await step(world.practiceId, world.matter, world.mt, "Μετά το παράθυρο", "2027-12-15");
    const foreign = await step(world.otherPracticeId, world.otherMatter, world.otherPerson, "Ξένη προθεσμία", "2026-12-20", true);
    const feed = await create(a);
    const res = await fetchFeed(a, feed.path);
    expect(res.statusCode).toBe(200);
    const uids = res.body.split("\r\n").filter((l) => l.startsWith("UID:")).map((l) => l.slice(4));
    expect(uids.sort()).toEqual([mine, lastDay, deadline].map((id) => `${id}@nomodesk`).sort());
    for (const id of [before, after, foreign]) expect(res.body).not.toContain(id);
    expect(res.body).toContain(`URL:${WEB}/matters/${world.matter}`);
    expect(res.body).not.toContain("Πελάτης ΑΕ");
  });

  it("serves another practice's feed with that practice's deadlines only", async () => {
    const a = await start();
    await step(world.practiceId, world.matter, world.np, "Προθεσμία του Α", "2026-12-20", true);
    const theirs = await step(world.otherPracticeId, world.otherMatter, world.otherPerson, "Προθεσμία του Β", "2026-12-21", true);
    const feed = await create(a, "other");
    const res = await fetchFeed(a, feed.path);
    expect(res.statusCode).toBe(200);
    expect(res.body.split("\r\n").filter((l) => l.startsWith("UID:"))).toEqual([`UID:${theirs}@nomodesk`]);
  });
});

describe("headers, status and revocation", () => {
  it("sends the feed as private for five minutes and the create and status answers as no-store", async () => {
    const a = await start();
    const feed = await create(a);
    expect(feed.res.headers["cache-control"]).toBe("no-store");
    const res = await fetchFeed(a, feed.path);
    expect(res.headers["content-type"]).toBe("text/calendar; charset=utf-8");
    expect(res.headers["cache-control"]).toBe("private, max-age=300");
    const status = await a.inject({ method: "GET", url: "/me/calendar-feed", headers: as("mt") });
    expect(status.headers["cache-control"]).toBe("no-store");
    const parsed = status.json() as { active: boolean; lastUsedAt: string | null };
    expect(parsed.active).toBe(true);
    expect(parsed.lastUsedAt).not.toBeNull();
  });

  it("keeps one row per person, replaces the hash on regeneration and records whether it replaced one", async () => {
    const a = await start();
    const first = await create(a);
    const second = await create(a);
    const rows = await q<{ token_hash: string }>(`select token_hash from calendar_feeds where person_id = $1`, [world.mt]);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(first.token);
    expect(JSON.stringify(rows)).not.toContain(second.token);
    expect(audit.entries.map((e) => e.meta?.replacedCount)).toEqual([0, 1]);
  });

  it("answers 204 to a revocation of nothing and writes no audit row", async () => {
    const a = await start();
    const res = await a.inject({ method: "DELETE", url: "/me/calendar-feed", headers: as("mt") });
    expect(res.statusCode).toBe(204);
    expect(audit.entries).toEqual([]);
  });
});

describe("limits and logs", () => {
  it("serves a valid token from an IP that has spent its miss budget, while that IP's next miss answers 429", async () => {
    const a = await start();
    const feed = await create(a);
    for (let i = 0; i < 30; i += 1) {
      expect((await fetchFeed(a, `/ical/fake-unknown-${i}/nomodesk.ics`, "198.51.100.7")).statusCode).toBe(404);
    }
    expect((await fetchFeed(a, feed.path, "198.51.100.7")).statusCode).toBe(200);
    const blocked = await fetchFeed(a, "/ical/fake-unknown-31/nomodesk.ics", "198.51.100.7");
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers["retry-after"]).toBeDefined();
    expect((await fetchFeed(a, feed.path, "198.51.100.7")).statusCode).toBe(200);
    expect((await fetchFeed(a, "/ical/fake-unknown-32/nomodesk.ics", "198.51.100.8")).statusCode).toBe(404);
  });

  it("writes no token into a log line, an audit row or a problem body", async () => {
    const a = await start();
    const feed = await create(a);
    await fetchFeed(a, feed.path);
    const dead = await fetchFeed(a, `/ical/${feed.token}x/nomodesk.ics`);
    expect(dead.body).not.toContain(feed.token);
    expect(logText).toContain("/ical/:token/nomodesk.ics");
    expect(logText).not.toContain(feed.token);
    expect(JSON.stringify(audit.entries)).not.toContain(feed.token);
  });
});

describe("URLs the router cannot take by itself", () => {
  it("answers a badly encoded and an over-long feed token exactly like an unknown token, and counts them against the IP budget", async () => {
    const a = await start();
    const reference = await fetchFeed(a, `/ical/${"Qk3-".repeat(11)}/nomodesk.ics`, "198.51.100.30");
    expect(reference.statusCode).toBe(404);
    const odd = [
      await fetchFeed(a, "/ical/%E0%A4/nomodesk.ics", "198.51.100.30"),
      await fetchFeed(a, "/ical/fake%ZZtoken/nomodesk.ics", "198.51.100.30"),
      await fetchFeed(a, `/ical/${"b".repeat(1025)}/nomodesk.ics`, "198.51.100.30"),
      await fetchFeed(a, `/ical/${"c".repeat(5000)}/nomodesk.ics`, "198.51.100.30"),
    ];
    for (const res of odd) {
      expect(res.statusCode).toBe(404);
      expect(bodyWithoutRequestId(res)).toEqual(bodyWithoutRequestId(reference));
      expect(stableHeaders(res)).toEqual(stableHeaders(reference));
    }
    for (let i = 0; i < 25; i += 1) await fetchFeed(a, "/ical/%E0/nomodesk.ics", "198.51.100.30");
    expect((await fetchFeed(a, "/ical/%E0/nomodesk.ics", "198.51.100.30")).statusCode).toBe(429);
  });

  it("answers a bad encoding or an over-long id elsewhere with a house problem, never the raw URL, and logs no URL", async () => {
    const a = await start();
    const secretish = "fake-token-in-a-bad-url-not-a-secret";
    const cases = [
      [`/clients/${secretish}%E0%A4`, 400],
      [`/nowhere/${secretish}%E0`, 404],
      [`/clients/${secretish}${"d".repeat(2000)}`, 400],
    ] as const;
    for (const [url, status] of cases) {
      const res = await a.inject({ method: "GET", url, headers: as("mt") });
      expect(res.statusCode).toBe(status);
      expect(res.headers["content-type"]).toContain("application/problem+json");
      expect(res.headers["x-request-id"]).toBe((res.json() as { requestId: string }).requestId);
      expect(res.headers["x-content-type-options"]).toBe("nosniff");
      expect(res.body).not.toContain(secretish);
      expect(res.body).not.toContain("FST_ERR");
    }
    expect(logText).not.toContain(secretish);
  });
});

describe("framework-error fuzz", () => {
  const LONG = "a".repeat(1100);
  const TOKENS = [
    "%E0", "%ZZ", "%", "a%E0%A4b", "fake%2Ftoken", LONG, "%41".repeat(400), `%E0${LONG}`, "%E0".repeat(400), `${LONG}%ZZ`,
  ];
  const SUFFIXES = ["/nomodesk.ics", "/nomodesk.ics?x=%E0%A4", "/nomodesk.ics#%E0"];
  const NESTED = [`%E0/${LONG}`, `${LONG}/%E0`, "a/b", `${"%E0".repeat(400)}/x`];

  it("answers every malformed, over-long or mixed feed URL, GET or HEAD, as the feed's own miss: same answer, counted, never the fallback", async () => {
    const a = await start();
    const reference = {
      GET: await a.inject({ method: "GET", url: `/ical/${"Qk3-".repeat(11)}/nomodesk.ics`, remoteAddress: "198.18.1.1" }),
      HEAD: await a.inject({ method: "HEAD", url: `/ical/${"Qk3-".repeat(11)}/nomodesk.ics`, remoteAddress: "198.18.1.2" }),
    };
    let ip = 0;
    for (const method of ["GET", "HEAD"] as const) {
      for (const token of TOKENS) {
        for (const suffix of SUFFIXES) {
          ip += 1;
          const remoteAddress = `198.18.2.${ip}`;
          const res = await a.inject({ method, url: `/ical/${token}${suffix}`, remoteAddress });
          const label = `${method} ${token.slice(0, 12)}…(${token.length}) ${suffix}`;
          expect(res.statusCode, label).toBe(404);
          expect(stableHeaders(res), label).toEqual(stableHeaders(reference[method]));
          if (method === "GET") expect(bodyWithoutRequestId(res), label).toEqual(bodyWithoutRequestId(reference.GET));
          // Counted as a miss: 29 more misses spend the budget and the next one answers 429.
          for (let i = 0; i < 29; i += 1) await a.inject({ method: "GET", url: `/ical/fake-${i}/nomodesk.ics`, remoteAddress });
          expect((await a.inject({ method: "GET", url: "/ical/fake-last/nomodesk.ics", remoteAddress })).statusCode, label).toBe(429);
        }
      }
      for (const nested of NESTED) {
        const res = await a.inject({ method, url: `/ical/${nested}/nomodesk.ics?q=%E0`, remoteAddress: "198.18.3.1" });
        expect(res.statusCode, nested.slice(0, 12)).toBe(404);
        if (method === "GET") expect(bodyWithoutRequestId(res)).toEqual(bodyWithoutRequestId(reference.GET));
        expect(res.headers["x-request-id"]).toBeDefined();
        expect(res.headers["x-content-type-options"]).toBe("nosniff");
      }
    }
    expect(logText).not.toContain(FALLBACK_LOG_TEXT);
    expect(logText).not.toContain("%E0");
    expect(logText).not.toContain(LONG.slice(0, 100));
  });

  it("answers malformed and over-long URLs elsewhere, GET or HEAD, with a house problem through the hooks, never the fallback", async () => {
    const a = await start();
    for (const method of ["GET", "HEAD"] as const) {
      for (const prefix of ["/clients/", "/matters/", "/nowhere/", "/"]) {
        for (const token of [...TOKENS, ...NESTED]) {
          for (const query of ["", "?x=%E0"]) {
            const res = await a.inject({ method, url: `${prefix}${token}${query}`, headers: as("mt") });
            const label = `${method} ${prefix}${token.slice(0, 12)} ${query}`;
            expect([400, 404], label).toContain(res.statusCode);
            expect(res.headers["content-type"], label).toContain("application/problem+json");
            expect(res.headers["x-request-id"], label).toBeDefined();
            expect(res.headers["x-content-type-options"], label).toBe("nosniff");
            if (method === "GET") expect(res.body, label).not.toContain("FST_ERR");
          }
        }
      }
    }
    expect(logText).not.toContain(FALLBACK_LOG_TEXT);
  });
});
