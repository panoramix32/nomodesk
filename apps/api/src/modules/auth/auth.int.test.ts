// Integration tests of the auth module's own behaviour beyond the acceptance files: cookie and body shapes, the
// get-session hook, invitations through AuthAdmin, the ready-screen flag, the cleanup job and log hygiene.
// Self-contained (src/ compiles on its own): the worker schema comes from test/setup/db.ts through DATABASE_URL.
import { Writable } from "node:stream";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp, type AppOverrides } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import { CapturingMailer } from "../mail/mailer.js";
import { cleanupAuth } from "./lifetime.js";
import { hashPassword } from "./password.js";

const WEB_ORIGIN = "http://localhost:3000";
const INITIAL_PASSWORD = "initial-password-test-value";
const NEW_PASSWORD = "builder-new-password-test";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
afterAll(async () => {
  await pool.end();
});

async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(text, params)).rows as T[];
}

async function count(table: string, where = "true", params: unknown[] = []): Promise<number> {
  const rows = await sql<{ n: string }>(`select count(*)::text as n from ${table} where ${where}`, params);
  return Number(rows[0]?.n ?? 0);
}

class Recording implements AuditRecorder {
  readonly entries: AuditEntry[] = [];
  async record(_db: unknown, entry: AuditEntry): Promise<void> {
    this.entries.push(entry);
  }
  byAction(action: string): AuditEntry[] {
    return this.entries.filter((e) => e.action === action);
  }
}

type App = FastifyInstance & { recorded: Recording };
const apps: App[] = [];

async function newApp(overrides: AppOverrides = {}): Promise<App> {
  const recorded = new Recording();
  const app = (await buildApp({
    ...overrides,
    audit: recorded,
    config: { LOG_LEVEL: overrides.logStream ? "info" : "silent", ...overrides.config },
  })) as App;
  app.recorded = recorded;
  apps.push(app);
  return app;
}

interface Cookie {
  name: string;
  value: string;
  attributes: Record<string, string | true>;
}

function setCookies(res: Pick<LightMyRequestResponse, "headers">): Cookie[] {
  const header = res.headers["set-cookie"];
  const lines = header === undefined ? [] : Array.isArray(header) ? header : [header];
  return lines.map((raw) => {
    const [pair = "", ...rest] = raw.split(";").map((p) => p.trim());
    const attributes: Record<string, string | true> = {};
    for (const a of rest) {
      const at = a.indexOf("=");
      if (at === -1) attributes[a.toLowerCase()] = true;
      else attributes[a.slice(0, at).toLowerCase()] = a.slice(at + 1);
    }
    return { name: pair.slice(0, pair.indexOf("=")), value: pair.slice(pair.indexOf("=") + 1), attributes };
  });
}

function jsonOf(res: Pick<LightMyRequestResponse, "body">): unknown {
  return res.body === "" ? null : JSON.parse(res.body);
}

function signInRequest(app: FastifyInstance, email: string, password: string) {
  return app.inject({
    method: "POST",
    url: "/auth/sign-in/email",
    headers: { origin: WEB_ORIGIN, "content-type": "application/json" },
    payload: { email, password },
  });
}

async function signIn(app: FastifyInstance, email: string, password: string) {
  const res = await signInRequest(app, email, password);
  const cookie = setCookies(res).find((c) => c.value !== "") ?? null;
  return { res, cookie, header: cookie ? `${cookie.name}=${cookie.value}` : "" };
}

function withCookie(app: FastifyInstance, header: string, method: "GET" | "POST", url: string, payload?: object) {
  return app.inject({
    method,
    url,
    headers: { cookie: header, ...(method === "GET" ? {} : { origin: WEB_ORIGIN, "content-type": "application/json" }) },
    ...(payload === undefined ? {} : { payload }),
  });
}

/** The session row behind a cookie, aged on the real clock (idle expiry = last use + 12 h). */
async function ageSession(cookie: Cookie, createdAgoMs: number, lastUsedAgoMs: number): Promise<string> {
  const now = Date.now();
  const lastUsed = new Date(now - lastUsedAgoMs);
  const rows = await sql<{ id: string }>(
    `update auth_session set created_at = $2, updated_at = $3, expires_at = $4 where starts_with($1, token) returning id`,
    [decodeURIComponent(cookie.value), new Date(now - createdAgoMs), lastUsed, new Date(lastUsed.getTime() + 12 * 3_600_000)],
  );
  expect(rows).toHaveLength(1);
  return rows[0]!.id;
}

interface Person {
  id: string;
  email: string;
  authUserId: string;
}
interface Office {
  practiceId: string;
  mt: Person;
  np: Person;
  tl: Person;
}

let initialHash = "";

async function truncateAll(): Promise<void> {
  const tables = await sql<{ t: string }>(
    `select table_name as t from information_schema.tables where table_schema = current_schema() and table_type = 'BASE TABLE'
       and table_name not like '%drizzle%'`,
  );
  if (tables.length > 0) await sql(`truncate ${tables.map((r) => `"${r.t}"`).join(", ")} cascade`);
}

async function createOffice(): Promise<Office> {
  initialHash ||= await hashPassword(INITIAL_PASSWORD);
  const practiceId = (await sql<{ id: string }>(`insert into practices (name) values ('Γραφείο') returning id`))[0]!.id;
  const person = async (key: string, admin: boolean): Promise<Person> => {
    const email = `${key}@office.example.test`;
    const authUserId = `auth-${key}`;
    await sql(`insert into auth_user (id, name, email, email_verified) values ($1, $2, $3, true)`, [authUserId, key, email]);
    await sql(`insert into auth_account (id, account_id, provider_id, user_id, password) values ($1, $2, 'credential', $2, $3)`, [
      `account-${key}`,
      authUserId,
      initialHash,
    ]);
    const rows = await sql<{ id: string }>(
      `insert into people (practice_id, kind, full_name, initials, email, is_admin, auth_user_id)
       values ($1, 'user', $2, $3, $4, $5, $6) returning id`,
      [practiceId, key, key.slice(0, 2).toUpperCase(), email, admin, authUserId],
    );
    return { id: rows[0]!.id, email, authUserId };
  };
  return { practiceId, mt: await person("mt", true), np: await person("np", false), tl: await person("tl", false) };
}

function captureLogs() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
  return { stream, text: () => chunks.join("") };
}

function tokenFromUrl(url: string): string {
  return new URL(url).searchParams.get("token") ?? "";
}

let office: Office;

beforeEach(async () => {
  await truncateAll();
  office = await createOffice();
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("sign-in and get-session answers", () => {
  it("sign-in sets exactly one cookie and neither answer carries the session token", async () => {
    const app = await newApp();
    const signed = await signIn(app, office.mt.email, INITIAL_PASSWORD);
    expect(signed.res.statusCode).toBe(200);
    expect(setCookies(signed.res).map((c) => c.name)).toEqual(["nomodesk.session_token"]);
    expect(signed.res.body).not.toContain(decodeURIComponent(signed.cookie!.value).split(".")[0]);
    expect(jsonOf(signed.res)).toMatchObject({ user: { email: office.mt.email } });

    const session = await withCookie(app, signed.header, "GET", "/auth/get-session");
    expect(session.statusCode).toBe(200);
    expect(session.headers["cache-control"]).toBe("no-store");
    const body = jsonOf(session) as { session: Record<string, unknown>; user: { email: string } };
    expect(body.user.email).toBe(office.mt.email);
    expect(body.session).not.toHaveProperty("token");
  });

  it("get-session without a cookie answers null", async () => {
    const app = await newApp();
    const res = await app.inject({ method: "GET", url: "/auth/get-session" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe("null");
  });

  it("get-session on an over-age session answers null, deletes the row and expires the cookie", async () => {
    const app = await newApp();
    const signed = await signIn(app, office.np.email, INITIAL_PASSWORD);
    const id = await ageSession(signed.cookie!, 7 * DAY + MINUTE, MINUTE);
    const res = await withCookie(app, signed.header, "GET", "/auth/get-session");
    expect(jsonOf(res)).toBeNull();
    expect(await count("auth_session", "id = $1", [id])).toBe(0);
    const expired = setCookies(res).find((c) => c.name === "nomodesk.session_token");
    expect(expired?.attributes["max-age"]).toBe("0");
  });

  it("get-session of a deactivated person answers null and deletes the session", async () => {
    const app = await newApp();
    const signed = await signIn(app, office.np.email, INITIAL_PASSWORD);
    await sql(`update people set active = false where id = $1`, [office.np.id]);
    expect(jsonOf(await withCookie(app, signed.header, "GET", "/auth/get-session"))).toBeNull();
    expect(await count("auth_session", "user_id = $1", [office.np.authUserId])).toBe(0);
  });

  it("change-password keeps the current session's creation time", async () => {
    const app = await newApp();
    const signed = await signIn(app, office.np.email, INITIAL_PASSWORD);
    const before = await sql<{ created_at: Date }>(`select created_at from auth_session where user_id = $1`, [office.np.authUserId]);
    const res = await withCookie(app, signed.header, "POST", "/auth/change-password", {
      currentPassword: INITIAL_PASSWORD,
      newPassword: NEW_PASSWORD,
      revokeOtherSessions: true,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain("token");
    const after = await sql<{ created_at: Date }>(`select created_at from auth_session where user_id = $1`, [office.np.authUserId]);
    expect(after).toEqual(before);
    expect(app.recorded.byAction("password_change")).toHaveLength(1);
  });
});

describe("sign-in limit under parallel attempts", () => {
  it("25 parallel wrong-password attempts for one email from one IP: at most 5 answer 401, the rest 429", async () => {
    const app = await newApp();
    const answers = await Promise.all(
      Array.from({ length: 25 }, () => signInRequest(app, office.np.email, "wrong-password-test-value")),
    );
    const statuses = answers.map((r) => r.statusCode);
    expect(statuses.filter((s) => s === 401)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(20);
    expect(answers.filter((r) => r.statusCode === 429).every((r) => Number(r.headers["retry-after"]) > 0)).toBe(true);
    expect(app.recorded.byAction("login_failed")).toHaveLength(5);
    // The budget is spent: the right password is refused too and no session is created.
    expect((await signInRequest(app, office.np.email, INITIAL_PASSWORD)).statusCode).toBe(429);
    expect(await count("auth_session")).toBe(0);
  });

  it("parallel correct sign-ins are never throttled, and do not consume the failure budget", async () => {
    const app = await newApp();
    const answers = await Promise.all(Array.from({ length: 10 }, () => signInRequest(app, office.np.email, INITIAL_PASSWORD)));
    expect(answers.map((r) => r.statusCode)).toEqual(Array(10).fill(200));
    expect(await count("auth_session", "user_id = $1", [office.np.authUserId])).toBe(10);
    const failures = await Promise.all(
      Array.from({ length: 4 }, () => signInRequest(app, office.np.email, "wrong-password-test-value")),
    );
    expect(failures.map((r) => r.statusCode)).toEqual([401, 401, 401, 401]);
    expect((await signInRequest(app, office.np.email, INITIAL_PASSWORD)).statusCode).toBe(200);
  });

  it("parallel attempts for different emails are limited independently", async () => {
    const app = await newApp();
    const answers = await Promise.all([
      ...Array.from({ length: 8 }, () => signInRequest(app, office.np.email, "wrong-password-test-value")),
      ...Array.from({ length: 8 }, () => signInRequest(app, office.tl.email, "wrong-password-test-value")),
    ]);
    const np = answers.slice(0, 8).map((r) => r.statusCode);
    const tl = answers.slice(8).map((r) => r.statusCode);
    expect(np.filter((s) => s === 401)).toHaveLength(5);
    expect(tl.filter((s) => s === 401)).toHaveLength(5);
  });
});

describe("AuthAdmin", () => {
  async function invitePerson(app: App) {
    const { authUserId } = await app.authAdmin.createInvitedUser(app.db, { email: "Giorgos@Office.Example.Test", name: "Γ. Δήμου" });
    const rows = await sql<{ id: string }>(
      `insert into people (practice_id, kind, full_name, initials, email, auth_user_id) values ($1, 'user', 'Γ. Δήμου', 'ΓΔ', $2, $3) returning id`,
      [office.practiceId, "giorgos@office.example.test", authUserId],
    );
    return { authUserId, personId: (rows[0] as { id: string }).id };
  }

  it("an invited user cannot sign in until the invitation link sets a password, which works once", async () => {
    const mailer = new CapturingMailer();
    const app = await newApp({ mailer });
    const { personId } = await invitePerson(app);
    expect((await signInRequest(app, "giorgos@office.example.test", INITIAL_PASSWORD)).statusCode).toBe(401);

    expect(await app.authAdmin.sendInvite(personId)).toEqual({ sent: true });
    const mail = mailer.last()!;
    expect(mail.to).toBe("giorgos@office.example.test");
    const link = mail.text.match(/https?:\/\/\S+/)?.[0] ?? "";
    expect(link.startsWith("http://localhost:3000/reset-password?token=")).toBe(true);
    expect(link).toContain("invite=1");
    const token = tokenFromUrl(link);
    expect(await count("auth_verification", "identifier like $1", [`%${token}%`])).toBe(0);

    const post = (payload: object) =>
      app.inject({ method: "POST", url: "/auth/reset-password", headers: { origin: WEB_ORIGIN }, payload });
    expect((await post({ token, newPassword: NEW_PASSWORD })).statusCode).toBe(200);
    expect((await signIn(app, "giorgos@office.example.test", NEW_PASSWORD)).res.statusCode).toBe(200);
    expect((await post({ token, newPassword: "another-password-test" })).statusCode).toBe(400);
  });

  it("setPassword voids an outstanding invitation link, so it cannot overwrite the operator-set password", async () => {
    const mailer = new CapturingMailer();
    const app = await newApp({ mailer });
    const { authUserId, personId } = await invitePerson(app);
    await app.authAdmin.sendInvite(personId);
    const token = tokenFromUrl(mailer.last()!.text.match(/https?:\/\/\S+/)?.[0] ?? "");
    await app.authAdmin.setPassword(authUserId, NEW_PASSWORD);
    expect(await count("auth_verification", "value = $1", [authUserId])).toBe(0);

    const late = await app.inject({
      method: "POST",
      url: "/auth/reset-password",
      headers: { origin: WEB_ORIGIN },
      payload: { token, newPassword: "overwriting-password-test" },
    });
    expect(late.statusCode).toBe(400);
    expect((await signIn(app, "giorgos@office.example.test", NEW_PASSWORD)).res.statusCode).toBe(200);
  });

  it("sendInvite answers sent: false without mail and never throws for it", async () => {
    const app = await newApp();
    const { personId } = await invitePerson(app);
    expect(app.mailer.enabled).toBe(false);
    expect(await app.authAdmin.sendInvite(personId)).toEqual({ sent: false });
    expect(await count("auth_verification")).toBe(0);
  });

  it("createUserWithPassword makes a login that signs in; setPassword revokes sessions; deleteAuthUser unlinks", async () => {
    const app = await newApp();
    const { authUserId } = await app.authAdmin.createUserWithPassword(app.db, {
      email: "new.user@office.example.test",
      name: "Νέος",
      password: NEW_PASSWORD,
    });
    // TL's person now signs in with the new login.
    await sql(`update people set auth_user_id = $1 where id = $2`, [authUserId, office.tl.id]);
    const signed = await signIn(app, "new.user@office.example.test", NEW_PASSWORD);
    expect(signed.res.statusCode).toBe(200);

    await app.authAdmin.setPassword(authUserId, "second-password-test");
    expect((await withCookie(app, signed.header, "GET", "/me")).statusCode).toBe(401);
    expect((await signIn(app, "new.user@office.example.test", "second-password-test")).res.statusCode).toBe(200);
    await app.authAdmin.revokeSessions(authUserId);
    expect(await count("auth_session", "user_id = $1", [authUserId])).toBe(0);

    await expect(
      app.authAdmin.createUserWithPassword(app.db, { email: "x@office.example.test", name: "X", password: "short" }),
    ).rejects.toMatchObject({ status: 400 });

    await app.authAdmin.deleteAuthUser(app.db, authUserId);
    expect(await count("auth_user", "id = $1", [authUserId])).toBe(0);
    expect(await count("people", "id = $1 and auth_user_id is null", [office.tl.id])).toBe(1);
  });
});

describe("/me and the ready screen", () => {
  it("firstLogin is true until POST /me/ready-seen, which is recorded once", async () => {
    const app = await newApp();
    const signed = await signIn(app, office.np.email, INITIAL_PASSWORD);
    const first = jsonOf(await withCookie(app, signed.header, "GET", "/me")) as { firstLogin: boolean; practice: { id: string } };
    expect(first.firstLogin).toBe(true);
    expect(first.practice.id).toBe(office.practiceId);

    expect((await withCookie(app, signed.header, "POST", "/me/ready-seen", {})).statusCode).toBe(204);
    expect((await withCookie(app, signed.header, "POST", "/me/ready-seen", {})).statusCode).toBe(204);
    const again = jsonOf(await withCookie(app, signed.header, "GET", "/me")) as { firstLogin: boolean };
    expect(again.firstLogin).toBe(false);
    expect(app.recorded.byAction("update")).toHaveLength(1);
  });

  it("without a session /me answers 401", async () => {
    const app = await newApp();
    expect((await app.inject({ method: "GET", url: "/me" })).statusCode).toBe(401);
  });
});

describe("password reset without mail", () => {
  it("answers the same 200 and creates no token", async () => {
    const app = await newApp();
    const res = await app.inject({
      method: "POST",
      url: "/auth/request-password-reset",
      headers: { origin: WEB_ORIGIN },
      payload: { email: office.np.email },
    });
    expect(res.statusCode).toBe(200);
    expect(jsonOf(res)).toEqual({ status: true });
    expect(await count("auth_verification")).toBe(0);
  });
});

describe("auth.cleanup job", () => {
  it("is registered and deletes expired and over-age sessions and expired tokens only", async () => {
    const app = await newApp();
    await app.ready();
    expect(app.jobs.list().map((j) => j.name)).toContain("auth.cleanup");
    const user = office.np.authUserId;
    const now = Date.now();
    const insert = (id: string, created: number, expires: number) =>
      sql(`insert into auth_session (id, token, user_id, created_at, updated_at, expires_at) values ($1, $1, $2, $3, $3, $4)`, [
        id,
        user,
        new Date(created),
        new Date(expires),
      ]);
    await insert("s-live", now - DAY, now + 3_600_000);
    await insert("s-idle-expired", now - DAY, now - MINUTE);
    await insert("s-over-age", now - 8 * DAY, now + 3_600_000);
    await sql(`insert into auth_verification (id, identifier, value, expires_at) values ('v-old', 'x', 'y', $1), ('v-new', 'z', 'y', $2)`, [
      new Date(now - MINUTE),
      new Date(now + 3_600_000),
    ]);
    expect(await cleanupAuth(app.db, now)).toEqual({ sessions: 2, verifications: 1 });
    expect((await sql<{ id: string }>(`select id from auth_session order by id`)).map((r) => r.id)).toEqual(["s-live"]);
    expect((await sql<{ id: string }>(`select id from auth_verification`)).map((r) => r.id)).toEqual(["v-new"]);
  });
});

describe("log hygiene", () => {
  it("neither the reset link, the session token nor a password reaches the logs", async () => {
    const logs = captureLogs();
    const mailer = new CapturingMailer();
    const app = await newApp({ mailer, logStream: logs.stream, config: { LOG_LEVEL: "debug" } });
    const failed = await signInRequest(app, office.np.email, "wrong-password-test-value");
    expect(failed.statusCode).toBe(401);
    const signed = await signIn(app, office.np.email, INITIAL_PASSWORD);
    await withCookie(app, signed.header, "GET", "/me");
    const reset = await app.inject({
      method: "POST",
      url: "/auth/request-password-reset",
      headers: { origin: WEB_ORIGIN },
      payload: { email: office.np.email },
    });
    expect(reset.statusCode).toBe(200);
    await expect.poll(() => mailer.sent.length).toBe(1);
    const token = tokenFromUrl(mailer.last()!.text.match(/https?:\/\/\S+/)?.[0] ?? "");
    expect(token).not.toBe("");

    const text = logs.text();
    expect(text).toContain("request completed");
    for (const secret of [token, decodeURIComponent(signed.cookie!.value).split(".")[0]!, INITIAL_PASSWORD, "wrong-password-test-value"]) {
      expect(text).not.toContain(secret);
    }
  });
});
