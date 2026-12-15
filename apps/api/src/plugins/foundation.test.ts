// The foundation plugins through buildApp and inject(): error model, Origin rule, default deny, body limit, logging,
// rate limits, health and config. No database: the unit config points DATABASE_URL at an unroutable port.
import { routes, type RouteDef } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { Writable } from "node:stream";
import { buildApp, type AppOverrides } from "../app.js";
import { ConfigError } from "../config/env.js";
import type { AuditEntry, AuditRecorder } from "../lib/audit.js";
import { limit } from "../lib/rate-limit.js";
import { defineRoute } from "../lib/route.js";
import type { SessionResolver } from "../lib/types.js";

// Local fakes: src tests are compiled into dist and cannot import test/helpers.
type Person = { id: string; practiceId: string; isAdmin?: boolean };
const ctx = (p: Person) => ({ personId: p.id, practiceId: p.practiceId, isAdmin: p.isAdmin ?? false, authUserId: "u-" + p.id });
const asPerson = (p: Person): SessionResolver => async () => ctx(p);
const asPeople = (people: Record<string, Person>): SessionResolver => async (request) => {
  const name = request.headers["x-test-person"];
  const p = typeof name === "string" ? people[name] : undefined;
  return p ? ctx(p) : null;
};
class RecordingAudit implements AuditRecorder {
  readonly entries: AuditEntry[] = [];
  async record(_db: unknown, entry: AuditEntry) {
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
const createTestApp = (overrides: AppOverrides = {}) =>
  buildApp({
    audit: new RecordingAudit(),
    ...overrides,
    config: { LOG_LEVEL: overrides.logStream ? "info" : "silent", ...overrides.config },
  });

const practiceId = "00000000-0000-4000-8000-000000000001";
const alice = { id: "00000000-0000-4000-8000-0000000000a1", practiceId };
const admin = { id: "00000000-0000-4000-8000-0000000000a2", practiceId, isAdmin: true };

const echo = {
  method: "POST",
  path: "/__t/echo",
  auth: "public",
  body: z.object({ name: z.string().max(5), note: z.string().optional() }),
  response: z.object({ name: z.string() }),
  status: 201,
  responseKind: "json",
} as const satisfies RouteDef;

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("error model", () => {
  it("answers an unknown path with a 404 problem and no stack", async () => {
    app = await createTestApp({ modulesDir: false });
    const res = await app.inject({ method: "GET", url: "/nowhere" });
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toMatch(/^application\/problem\+json/);
    const body = res.json();
    expect(body).toMatchObject({ type: "about:blank", title: "Not Found", status: 404, code: "not-found" });
    expect(body.requestId).toBe(res.headers["x-request-id"]);
    expect(body).not.toHaveProperty("stack");
  });

  it("maps a zod failure to 400 with field paths and codes, never the value", async () => {
    app = await createTestApp({ modulesDir: false });
    defineRoute(app, echo, async (request) => ({ name: request.body.name }));
    const res = await app.inject({ method: "POST", url: "/__t/echo", payload: { name: "secret-value" } });
    expect(res.statusCode).toBe(400);
    expect(res.headers["content-type"]).toMatch(/^application\/problem\+json/);
    const body = res.json();
    expect(body.code).toBe("validation.failed");
    expect(body.errors).toEqual([{ path: "name", code: "too_big" }]);
    expect(res.body).not.toContain("secret-value");
  });

  it("answers the contract status and validated body on success", async () => {
    app = await createTestApp({ modulesDir: false });
    defineRoute(app, echo, async (request) => ({ name: request.body.name }));
    const res = await app.inject({ method: "POST", url: "/__t/echo", payload: { name: "Ana" } });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ name: "Ana" });
  });

  it("hides the message and stack of an unexpected error", async () => {
    const logs = captureLogs();
    app = await createTestApp({ modulesDir: false, logStream: logs.stream });
    defineRoute(app, { ...echo, path: "/__t/boom", body: undefined }, async () => {
      throw new Error("select * from secret_table");
    });
    const res = await app.inject({ method: "POST", url: "/__t/boom" });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ status: 500, code: "internal" });
    expect(res.json().requestId).toEqual(expect.any(String));
    expect(res.body).not.toContain("secret_table");
    expect(res.body).not.toMatch(/at .*\.ts:\d+/);
    // The log keeps the class and the frames for the operator, never the message of a plain Error (lib/safe-error.ts).
    const line = logs.records().find((r) => r.msg === "request failed");
    expect(line?.err).toMatchObject({ type: "Error" });
    expect(logs.text()).not.toContain("secret_table");
  });

  it("answers malformed JSON with 400 without echoing it", async () => {
    app = await createTestApp({ modulesDir: false });
    defineRoute(app, echo, async (request) => ({ name: request.body.name }));
    const res = await app.inject({
      method: "POST",
      url: "/__t/echo",
      headers: { "content-type": "application/json" },
      payload: '{"name": hunter2',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("request.invalid");
    expect(res.body).not.toContain("hunter2");
  });

  it("answers a JSON body over 1 MB with 413", async () => {
    app = await createTestApp({ modulesDir: false });
    defineRoute(app, echo, async (request) => ({ name: request.body.name }));
    const payload = JSON.stringify({ note: "x".repeat(1024 * 1024) });
    const res = await app.inject({
      method: "POST",
      url: "/__t/echo",
      headers: { "content-type": "application/json" },
      payload,
    });
    expect(res.statusCode).toBe(413);
    expect(res.json().code).toBe("request.too-large");
  });
});

describe("Origin rule", () => {
  async function originApp() {
    let calls = 0;
    const instance = await createTestApp({ modulesDir: false, config: { CORS_ORIGINS: ["http://localhost:3000"] } });
    defineRoute(instance, { ...echo, path: "/__t/origin", body: undefined }, async () => {
      calls += 1;
      return { name: "ok" };
    });
    return { instance, calls: () => calls };
  }

  it.each([
    ["a foreign Origin", { origin: "https://evil.example" }, 403],
    ["a cookie without Origin", { cookie: "sid=abc" }, 403],
    ["neither cookie nor Origin", {}, 201],
    ["an allowed Origin", { origin: "http://localhost:3000" }, 201],
    ["an allowed Origin with a cookie", { origin: "http://localhost:3000", cookie: "sid=abc" }, 201],
  ])("answers %s with %i", async (_label, headers, status) => {
    const { instance, calls } = await originApp();
    app = instance;
    const res = await app.inject({ method: "POST", url: "/__t/origin", headers });
    expect(res.statusCode).toBe(status);
    expect(calls()).toBe(status === 201 ? 1 : 0);
    if (status === 403) expect(res.json().code).toBe("auth.origin-rejected");
  });

  it("lets safe methods through whatever the Origin", async () => {
    app = await createTestApp({ modulesDir: false });
    defineRoute(app, { ...echo, method: "GET", path: "/__t/get", body: undefined, status: 200 }, async () => ({
      name: "ok",
    }));
    const res = await app.inject({ method: "GET", url: "/__t/get", headers: { origin: "https://evil.example" } });
    expect(res.statusCode).toBe(200);
  });

  it("answers a CORS preflight for an allowed origin without a session", async () => {
    app = await createTestApp({ modulesDir: false });
    const res = await app.inject({
      method: "OPTIONS",
      url: "/me",
      headers: { origin: "http://localhost:3000", "access-control-request-method": "POST" },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  });
});

describe("default deny", () => {
  it("answers 401 on a route registered without defineRoute and never runs its handler", async () => {
    let ran = false;
    app = await createTestApp({ modulesDir: false });
    app.get("/__t/raw", async () => {
      ran = true;
      return { ok: true };
    });
    const res = await app.inject({ method: "GET", url: "/__t/raw" });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe("auth.unauthenticated");
    expect(ran).toBe(false);
  });

  it("answers 401 on a user route without a session, before validation", async () => {
    app = await createTestApp({ modulesDir: false });
    defineRoute(app, { ...echo, auth: "user" }, async (request) => ({ name: request.body.name }));
    const res = await app.inject({ method: "POST", url: "/__t/echo", payload: { name: "toolong" } });
    expect(res.statusCode).toBe(401);
  });

  it("sets request.auth from the resolver on user routes", async () => {
    app = await createTestApp({ modulesDir: false, sessionResolver: asPerson(alice) });
    defineRoute(app, { ...echo, method: "GET", auth: "user", body: undefined, status: 200 }, async (request) => ({
      name: request.auth?.personId ?? "none",
    }));
    const res = await app.inject({ method: "GET", url: "/__t/echo" });
    expect(res.statusCode).toBe(200);
    expect(res.json().name).toBe(alice.id);
  });

  it("answers 403 on an admin route for a non-admin and 200 for an admin", async () => {
    app = await createTestApp({ modulesDir: false, sessionResolver: asPeople({ alice, admin }) });
    defineRoute(app, { ...echo, method: "GET", auth: "admin", body: undefined, status: 200 }, async () => ({
      name: "ok",
    }));
    expect((await app.inject({ method: "GET", url: "/__t/echo", headers: { "x-test-person": "alice" } })).statusCode).toBe(
      403,
    );
    expect((await app.inject({ method: "GET", url: "/__t/echo", headers: { "x-test-person": "admin" } })).statusCode).toBe(
      200,
    );
    expect((await app.inject({ method: "GET", url: "/__t/echo" })).statusCode).toBe(401);
  });

  it("refuses to register a contract entry without an auth level", async () => {
    app = await createTestApp({ modulesDir: false });
    const broken = { ...echo, auth: undefined } as unknown as RouteDef;
    expect(() => defineRoute(app!, broken, async () => ({ name: "x" }))).toThrow(/auth level/);
  });

  it("keeps an injected resolver and recorder over later installs", async () => {
    const audit = new RecordingAudit();
    app = await createTestApp({ modulesDir: false, sessionResolver: asPerson(alice), audit });
    app.setSessionResolver(async () => null);
    app.setAuditRecorder({ record: async () => {} });
    expect(app.audit).toBe(audit);
    defineRoute(app, { ...echo, method: "GET", auth: "user", body: undefined, status: 200 }, async () => ({
      name: "ok",
    }));
    expect((await app.inject({ method: "GET", url: "/__t/echo" })).statusCode).toBe(200);
  });

  it("fails closed when no audit recorder is installed", async () => {
    app = await buildApp({ modulesDir: false, config: { LOG_LEVEL: "silent" } });
    defineRoute(app, { ...echo, method: "GET", body: undefined, status: 200 }, async () => {
      await app!.audit.record(app!.db, {
        practiceId,
        actorPersonId: null,
        action: "view",
        entityType: "today",
      });
      return { name: "served" };
    });
    const res = await app.inject({ method: "GET", url: "/__t/echo" });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain("served");
  });
});

describe("logging", () => {
  it("never logs the cookie, the password or the raw URL, and logs the route pattern", async () => {
    const logs = captureLogs();
    app = await createTestApp({ modulesDir: false, logStream: logs.stream });
    defineRoute(app, { ...echo, path: "/__t/login/:token", params: z.object({ token: z.string() }), body: z.object({
      password: z.string(),
    }) }, async () => ({ name: "ok" }));
    const res = await app.inject({
      method: "POST",
      url: "/__t/login/feed-token-abc?q=search-term",
      headers: { cookie: "nomodesk.session=cookie-value-123" },
      payload: { password: "correct-horse-test-value" },
    });
    // A cookie without Origin is refused; the request is still logged.
    expect(res.statusCode).toBe(403);
    const text = logs.text();
    expect(text).not.toContain("cookie-value-123");
    expect(text).not.toContain("correct-horse-test-value");
    expect(text).not.toContain("feed-token-abc");
    expect(text).not.toContain("search-term");
    const line = logs.records().find((r) => r.msg === "request completed");
    expect(line).toMatchObject({ method: "POST", route: "/__t/login/:token", status: 403, personId: null });
    expect(line?.requestId).toEqual(expect.any(String));
  });

  it("redacts credential fields in anything a module logs", async () => {
    const logs = captureLogs();
    app = await createTestApp({ modulesDir: false, logStream: logs.stream });
    app.log.info({ body: { password: "pw-test-1" }, token: "tok-test-2", headers: { cookie: "c-test-3" } }, "oops");
    const text = logs.text();
    expect(text).not.toMatch(/pw-test-1|tok-test-2|c-test-3/);
  });
});

describe("rate limits", () => {
  it("limits one key with limit() and answers 429 with Retry-After", async () => {
    app = await createTestApp({ modulesDir: false });
    const perIp = limit(app, { max: 2, windowMs: 60_000 });
    app.post(
      "/__t/limited",
      { config: { auth: "public" }, preHandler: perIp.preHandler },
      async () => ({ ok: true }),
    );
    const call = () => app!.inject({ method: "POST", url: "/__t/limited" });
    expect((await call()).statusCode).toBe(200);
    expect((await call()).statusCode).toBe(200);
    const third = await call();
    expect(third.statusCode).toBe(429);
    expect(third.json().code).toBe("rate-limited");
    expect(Number(third.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("check() refuses once hit() has spent the budget, without counting", async () => {
    app = await createTestApp({ modulesDir: false });
    const failures = limit(app, { key: () => "same", max: 2, windowMs: 60_000 });
    app.post("/__t/attempt", { config: { auth: "public" } }, async (request) => {
      await failures.check(request);
      await failures.hit(request);
      return { ok: true };
    });
    const call = () => app!.inject({ method: "POST", url: "/__t/attempt" });
    expect((await call()).statusCode).toBe(200);
    expect((await call()).statusCode).toBe(200);
    expect((await call()).statusCode).toBe(429);
  });

  it("limits authenticated requests per person at 300 per minute", async () => {
    app = await createTestApp({ modulesDir: false, sessionResolver: asPeople({ alice, admin }) });
    defineRoute(app, { ...echo, method: "GET", auth: "user", body: undefined, status: 200 }, async () => ({
      name: "ok",
    }));
    const as = (who: string) => app!.inject({ method: "GET", url: "/__t/echo", headers: { "x-test-person": who } });
    for (let i = 0; i < 300; i += 1) expect((await as("alice")).statusCode).toBe(200);
    const over = await as("alice");
    expect(over.statusCode).toBe(429);
    expect(over.headers["retry-after"]).toBeDefined();
    expect((await as("admin")).statusCode).toBe(200);
  });
});

describe("system routes", () => {
  it("reports degraded with 503 when the database is unreachable", async () => {
    app = await createTestApp({ config: { APP_VERSION: "1.2.3" } });
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: "degraded", db: "error", version: "1.2.3" });
  });

  it("includes a registered storage check", async () => {
    app = await createTestApp();
    app.health.register("storage", async () => "off");
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.json().storage).toBe("off");
  });

  it("serves the public flags from the configuration", async () => {
    app = await createTestApp({ config: { DEMO_MODE: true, SMTP_URL: undefined, APP_VERSION: "1.2.3" } });
    const res = await app.inject({ method: "GET", url: "/config" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ demoMode: true, mailEnabled: false, version: "1.2.3" });
  });

  it("emits OpenAPI for the contract routes", async () => {
    app = await createTestApp();
    await app.ready();
    const doc = app.swagger() as { paths: Record<string, unknown> };
    expect(Object.keys(doc.paths)).toEqual(expect.arrayContaining([routes.health.path, routes.config.path]));
  });

  it("pins the business clock to FIXED_NOW", async () => {
    app = await createTestApp({ modulesDir: false });
    expect(app.clock.today()).toBe("2026-12-14");
  });
});

describe("boot", () => {
  it("refuses an unsafe production configuration before anything listens", async () => {
    await expect(
      buildApp({ modulesDir: false, config: { NODE_ENV: "production", FIXED_NOW: "2026-12-14T09:00:00+02:00" } }),
    ).rejects.toBeInstanceOf(ConfigError);
  });
});
