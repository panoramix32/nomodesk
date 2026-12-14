// Wave 1 acceptance tests of sign-in, sessions and the six-path allow-list (SPEC §6), through the public HTTP surface
// of the API and the auth tables. Users are fixtures written with SQL (an Argon2id credential for INITIAL_PASSWORD):
// the demo seed is built after this card and itself depends on it. Session lifetimes run on the real clock.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, truncateAll, type TestApp } from "../helpers/index.js";
import {
  bodyWithoutRequestId,
  jsonOf,
  setCookies,
  sessionCookie,
  signIn,
  signInRequest,
  WEB_ORIGIN,
  withCookie,
} from "../helpers/ac/http.js";
import {
  ageSession,
  count,
  createOffice,
  DAY,
  HOUR,
  INITIAL_PASSWORD,
  MINUTE,
  sql,
  type Office,
} from "../helpers/ac/office.js";

const apps: TestApp[] = [];
let office: Office;

async function newApp(overrides: Parameters<typeof createTestApp>[0] = {}): Promise<TestApp> {
  const app = await createTestApp(overrides);
  apps.push(app);
  return app;
}

beforeEach(async () => {
  await truncateAll();
  office = await createOffice();
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("AC-AUTH-1: signing in", () => {
  it("AC-AUTH-1: the right email and password answer 200 with a host-only HttpOnly SameSite=Lax cookie that opens /me as the admin", async () => {
    const app = await newApp();
    const signed = await signIn(app, office.mt.email, INITIAL_PASSWORD);
    expect(signed.res.statusCode).toBe(200);
    expect(signed.cookie, "a session cookie is set").not.toBeNull();
    const attributes = signed.cookie?.attributes ?? {};
    expect(attributes.httponly).toBe(true);
    expect(String(attributes.samesite).toLowerCase()).toBe("lax");
    expect(attributes.path).toBe("/");
    expect(attributes.domain).toBeUndefined();

    const me = await withCookie(app, signed.header, "GET", "/me");
    expect(me.statusCode).toBe(200);
    const body = me.json() as { person: { id: string; fullName: string; isAdmin: boolean } };
    expect(body.person.id).toBe(office.mt.id);
    expect(body.person.fullName).toBe(office.mt.fullName);
    expect(body.person.isAdmin).toBe(true);
  });
});

describe("AC-AUTH-2: no account enumeration", () => {
  it("AC-AUTH-2: a wrong password and an unknown email both answer 401 with the same body and set no cookie", async () => {
    const app = await newApp();
    const wrongPassword = await signInRequest(app, office.mt.email, "not-the-right-password-test");
    const unknownEmail = await signInRequest(app, "nobody@office.example.test", "not-the-right-password-test");
    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownEmail.statusCode).toBe(401);
    expect(bodyWithoutRequestId(wrongPassword)).toEqual(bodyWithoutRequestId(unknownEmail));
    expect(wrongPassword.headers["set-cookie"]).toBeUndefined();
    expect(unknownEmail.headers["set-cookie"]).toBeUndefined();
  });
});

describe("AC-AUTH-3: sign-in throttle", () => {
  it("AC-AUTH-3: after 5 failed attempts the 6th, with the correct password, answers 429 with Retry-After and creates no session", async () => {
    const app = await newApp();
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const failed = await signInRequest(app, office.np.email, "not-the-right-password-test");
      expect(failed.statusCode, `failed attempt ${attempt}`).toBe(401);
    }
    const sixth = await signInRequest(app, office.np.email, INITIAL_PASSWORD);
    expect(sixth.statusCode).toBe(429);
    expect(Number(sixth.headers["retry-after"])).toBeGreaterThan(0);
    expect(sessionCookie(sixth)).toBeNull();
    expect(await count("auth_session")).toBe(0);
  });
});

describe("AC-AUTH-4: signing out", () => {
  it("AC-AUTH-4: sign-out removes the session row and the old cookie no longer opens /me", async () => {
    const app = await newApp();
    const signed = await signIn(app, office.np.email, INITIAL_PASSWORD);
    expect(signed.res.statusCode).toBe(200);
    expect(await count("auth_session", "user_id = $1", [office.np.authUserId])).toBe(1);

    const out = await withCookie(app, signed.header, "POST", "/auth/sign-out", {});
    expect(out.statusCode).toBe(200);
    expect(await count("auth_session", "user_id = $1", [office.np.authUserId])).toBe(0);
    const me = await withCookie(app, signed.header, "GET", "/me");
    expect(me.statusCode).toBe(401);
  });
});

describe("AC-AUTH-5: idle timeout", () => {
  it("AC-AUTH-5: a session last used 12 hours and 1 minute ago (real clock) answers 401 on /me", async () => {
    const app = await newApp();
    const signed = await signIn(app, office.mt.email, INITIAL_PASSWORD);
    expect((await withCookie(app, signed.header, "GET", "/me")).statusCode, "a fresh session is accepted").toBe(200);

    expect(signed.cookie).not.toBeNull();
    await ageSession(signed.cookie!, 12 * HOUR + MINUTE, 12 * HOUR + MINUTE);
    const me = await withCookie(app, signed.header, "GET", "/me");
    expect(me.statusCode).toBe(401);
  });
});

describe("AC-AUTH-6: the six-path allow-list", () => {
  it("AC-AUTH-6: sign-up, session listing, user update, email change and user deletion answer 404 with or without a session, change nothing, and the six allowed paths still answer", async () => {
    const app = await newApp();
    const signed = await signIn(app, office.np.email, INITIAL_PASSWORD);
    expect(signed.res.statusCode, "the control sign-in works").toBe(200);
    const snapshot = async () =>
      JSON.stringify(await sql(`select id, name, email, email_verified, image, updated_at from auth_user order by id`));
    const before = await snapshot();

    const blocked = [
      { method: "POST", url: "/auth/sign-up/email", payload: { email: "new.user@office.example.test", password: "a-valid-password-test-1", name: "Νέος Χρήστης" } },
      { method: "GET", url: "/auth/list-sessions", payload: undefined },
      { method: "POST", url: "/auth/update-user", payload: { name: "Άλλο όνομα" } },
      { method: "POST", url: "/auth/change-email", payload: { newEmail: "other@office.example.test" } },
      { method: "POST", url: "/auth/delete-user", payload: {} },
    ] as const;
    const answers: Array<{ case: string; status: number }> = [];
    for (const entry of blocked) {
      for (const withSession of [false, true]) {
        const res = await app.inject({
          method: entry.method,
          url: entry.url,
          headers: {
            origin: WEB_ORIGIN,
            "content-type": "application/json",
            ...(withSession ? { cookie: signed.header } : {}),
          },
          ...(entry.payload === undefined ? {} : { payload: entry.payload }),
        });
        answers.push({ case: `${entry.method} ${entry.url} ${withSession ? "with" : "without"} session`, status: res.statusCode });
      }
    }
    expect(answers.filter((a) => a.status !== 404)).toEqual([]);
    expect(await snapshot()).toBe(before);
    expect(await count("auth_user", "email = 'new.user@office.example.test'")).toBe(0);

    const allowed: Array<{ name: string; status: number }> = [];
    const post = (url: string, payload: unknown, cookie = "") =>
      app.inject({
        method: "POST",
        url,
        headers: { origin: WEB_ORIGIN, "content-type": "application/json", ...(cookie ? { cookie } : {}) },
        payload: payload as object,
      });
    allowed.push({ name: "sign-in", status: (await signInRequest(app, office.np.email, "not-the-right-password-test")).statusCode });
    allowed.push({ name: "get-session", status: (await withCookie(app, signed.header, "GET", "/auth/get-session")).statusCode });
    allowed.push({
      name: "change-password",
      status: (await post("/auth/change-password", { currentPassword: "not-the-right-password-test", newPassword: "another-valid-password-1" }, signed.header)).statusCode,
    });
    allowed.push({
      name: "reset-password",
      status: (await post("/auth/reset-password", { token: "unknown-token-test", newPassword: "another-valid-password-1" })).statusCode,
    });
    allowed.push({ name: "request-password-reset", status: (await post("/auth/request-password-reset", { email: "nobody@office.example.test" })).statusCode });
    allowed.push({ name: "sign-out", status: (await post("/auth/sign-out", {}, signed.header)).statusCode });
    expect(allowed.filter((a) => a.status === 404 || a.status >= 500)).toEqual([]);
    expect(allowed.find((a) => a.name === "sign-in")?.status).toBe(401);
    expect(allowed.find((a) => a.name === "get-session")?.status).toBe(200);
  });
});

describe("AC-AUTH-19: a deactivated person", () => {
  it("AC-AUTH-19: after the person is set inactive in the database the old cookie answers 401 and a new sign-in is refused", async () => {
    const app = await newApp();
    const signed = await signIn(app, office.np.email, INITIAL_PASSWORD);
    expect((await withCookie(app, signed.header, "GET", "/me")).statusCode, "active person is accepted").toBe(200);

    await sql(`update people set active = false where id = $1`, [office.np.id]);
    expect((await withCookie(app, signed.header, "GET", "/me")).statusCode).toBe(401);

    const again = await signInRequest(app, office.np.email, INITIAL_PASSWORD);
    expect([401, 403]).toContain(again.statusCode);
    expect(sessionCookie(again)).toBeNull();
  });
});

describe("AC-AUTH-21: absolute session lifetime", () => {
  it("AC-AUTH-21: a session created 7 days and 1 minute ago is refused and deleted by /me and by get-session even when used 5 minutes ago; one created 6 days ago is accepted by both", async () => {
    const app = await newApp();
    const readSession = (res: { body: string }) => jsonOf(res) as null | { user?: { email?: string } | null; session?: unknown };

    // Over-age: each path is checked on its own session, so neither relies on the other having deleted the row.
    for (const order of [["get-session", "me"], ["me", "get-session"]] as const) {
      const signed = await signIn(app, office.mt.email, INITIAL_PASSWORD);
      expect(signed.res.statusCode).toBe(200);
      const sessionId = await ageSession(signed.cookie!, 7 * DAY + MINUTE, 5 * MINUTE);
      for (const path of order) {
        if (path === "me") {
          expect((await withCookie(app, signed.header, "GET", "/me")).statusCode, `/me first=${order[0]}`).toBe(401);
        } else {
          const session = readSession(await withCookie(app, signed.header, "GET", "/auth/get-session"));
          expect(session?.user ?? null, `get-session reports no user, first=${order[0]}`).toBeNull();
        }
        if (path === order[0]) {
          expect(await count("auth_session", "id = $1", [sessionId]), `row deleted by ${path}`).toBe(0);
        }
      }
    }

    // Within 7 days.
    const signed = await signIn(app, office.mt.email, INITIAL_PASSWORD);
    await ageSession(signed.cookie!, 6 * DAY, 5 * MINUTE);
    const me = await withCookie(app, signed.header, "GET", "/me");
    expect(me.statusCode).toBe(200);
    expect((me.json() as { person: { id: string } }).person.id).toBe(office.mt.id);
    const session = readSession(await withCookie(app, signed.header, "GET", "/auth/get-session"));
    expect(session?.user?.email).toBe(office.mt.email);
  });
});

describe("AC-SEC-8: production cookie flags", () => {
  it("AC-SEC-8: with the API configured as in production the session cookie carries Secure, HttpOnly and SameSite=Lax", async () => {
    const origin = "https://app.example.test";
    const app = await newApp({
      config: {
        NODE_ENV: "production",
        AUTH_SECRET: "kf8q-fake-test-secret-for-boot-checks-0123456789",
        PUBLIC_WEB_URL: origin,
        PUBLIC_API_URL: "https://api.example.test",
        CORS_ORIGINS: [origin],
        FIXED_NOW: undefined,
      },
    });
    const signed = await signIn(app, office.mt.email, INITIAL_PASSWORD, { origin });
    expect(signed.res.statusCode).toBe(200);
    const attributes = signed.cookie?.attributes ?? {};
    expect(attributes.secure).toBe(true);
    expect(attributes.httponly).toBe(true);
    expect(String(attributes.samesite).toLowerCase()).toBe("lax");
    expect(setCookies(signed.res).length).toBeGreaterThan(0);
  });
});

describe("AC-NFR-2: per-person request limit", () => {
  it("AC-NFR-2: the 301st authenticated request within a minute answers 429 after 300 answered 200", async () => {
    const app = await newApp();
    const signed = await signIn(app, office.np.email, INITIAL_PASSWORD);
    expect(signed.res.statusCode).toBe(200);
    const statuses: number[] = [];
    for (let i = 0; i < 300; i += 1) statuses.push((await withCookie(app, signed.header, "GET", "/me")).statusCode);
    expect(statuses.filter((s) => s !== 200)).toEqual([]);
    const last = await withCookie(app, signed.header, "GET", "/me");
    expect(last.statusCode).toBe(429);
  });
});

describe("AC-AUDIT-5: authentication events", () => {
  it("AC-AUDIT-5: a successful sign-in, a failed one and a sign-out each add one row (login, login_failed, logout) and the failed one holds the IP but not the email or the password", async () => {
    const app = await newApp();
    const audit = app.recordedAudit!;
    const ip = "203.0.113.7";
    const triedPassword = "tried-password-test-value";

    audit.clear();
    const ok = await signIn(app, office.np.email, INITIAL_PASSWORD, { remoteAddress: ip });
    expect(ok.res.statusCode).toBe(200);
    expect(audit.entries.map((e) => e.action)).toEqual(["login"]);

    audit.clear();
    const failed = await signInRequest(app, office.np.email, triedPassword, { remoteAddress: ip });
    expect(failed.statusCode).toBe(401);
    expect(audit.entries.map((e) => e.action)).toEqual(["login_failed"]);
    const row = audit.entries[0]!;
    expect(row.ip).toBe(ip);
    expect(row.actorPersonId).toBeNull();
    const serialised = JSON.stringify(row);
    expect(serialised).not.toContain(office.np.email);
    expect(serialised).not.toContain(triedPassword);

    audit.clear();
    const out = await withCookie(app, ok.header, "POST", "/auth/sign-out", {}, { remoteAddress: ip });
    expect(out.statusCode).toBe(200);
    expect(audit.entries.map((e) => e.action)).toEqual(["logout"]);
  });
});
