// Integration tests of the auth abuse budgets (abuse.ts, hash-gate.ts) and of the link voiding of the password flows
// (reset.ts): a client cycling emails or tokens is throttled per address, X-Forwarded-For from an untrusted peer and
// addresses of one IPv6 /64 do not buy a new budget, saturated hashing answers 429 without a failure row, and a reset
// or password change leaves no other reset or invitation link usable.
// Self-contained (src/ compiles on its own): the worker schema comes from test/setup/db.ts through DATABASE_URL.
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp, type AppOverrides } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import { CapturingMailer } from "../mail/mailer.js";
import { hashPassword } from "./password.js";

const WEB_ORIGIN = "http://localhost:3000";
const INITIAL_PASSWORD = "initial-password-test-value";
const NEW_PASSWORD = "abuse-new-password-test";
const WRONG_PASSWORD = "wrong-password-test-value";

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
  const app = (await buildApp({ ...overrides, audit: recorded, config: { LOG_LEVEL: "silent", ...overrides.config } })) as App;
  app.recorded = recorded;
  apps.push(app);
  return app;
}

interface Person {
  id: string;
  email: string;
  authUserId: string;
}

let initialHash = "";
let np: Person;

async function truncateAll(): Promise<void> {
  const tables = await sql<{ t: string }>(
    `select table_name as t from information_schema.tables where table_schema = current_schema() and table_type = 'BASE TABLE'
       and table_name not like '%drizzle%'`,
  );
  if (tables.length > 0) await sql(`truncate ${tables.map((r) => `"${r.t}"`).join(", ")} cascade`);
}

async function createOffice(): Promise<Person> {
  initialHash ||= await hashPassword(INITIAL_PASSWORD);
  const practiceId = (await sql<{ id: string }>(`insert into practices (name) values ('Γραφείο') returning id`))[0]!.id;
  const email = "np@office.example.test";
  const authUserId = "auth-np";
  await sql(`insert into auth_user (id, name, email, email_verified) values ($1, 'np', $2, true)`, [authUserId, email]);
  await sql(`insert into auth_account (id, account_id, provider_id, user_id, password) values ('account-np', $1, 'credential', $1, $2)`, [
    authUserId,
    initialHash,
  ]);
  const rows = await sql<{ id: string }>(
    `insert into people (practice_id, kind, full_name, initials, email, is_admin, auth_user_id)
     values ($1, 'user', 'np', 'NP', $2, true, $3) returning id`,
    [practiceId, email, authUserId],
  );
  return { id: rows[0]!.id, email, authUserId };
}

beforeEach(async () => {
  await truncateAll();
  np = await createOffice();
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

interface From {
  remoteAddress?: string;
  headers?: Record<string, string>;
}

function post(app: FastifyInstance, url: string, payload: object, from: From = {}) {
  return app.inject({
    method: "POST",
    url,
    headers: { origin: WEB_ORIGIN, "content-type": "application/json", ...from.headers },
    payload,
    ...(from.remoteAddress ? { remoteAddress: from.remoteAddress } : {}),
  });
}

const signIn = (app: FastifyInstance, email: string, password: string, from?: From) =>
  post(app, "/auth/sign-in/email", { email, password }, from);

function cookieOf(res: LightMyRequestResponse): string {
  const header = res.headers["set-cookie"];
  const first = (Array.isArray(header) ? header : [header ?? ""]).find((l) => l.includes("=") && !l.startsWith("=")) ?? "";
  return first.split(";")[0] ?? "";
}

function tokenOf(mailer: CapturingMailer): string {
  const link = mailer.last()?.text.match(/https?:\/\/\S+/)?.[0] ?? "";
  return new URL(link).searchParams.get("token") ?? "";
}

const statuses = (answers: LightMyRequestResponse[]) => answers.map((r) => r.statusCode);

describe("sign-in budget per client address", () => {
  it("a client cycling emails is refused after 30 failed attempts, even with a right password, while another client still signs in", async () => {
    const app = await newApp();
    const attacker = { remoteAddress: "203.0.113.10" };
    for (let i = 0; i < 30; i += 1) {
      const res = await signIn(app, `nobody-${i}@office.example.test`, WRONG_PASSWORD, attacker);
      expect(res.statusCode, `attempt ${i + 1}`).toBe(401);
    }
    const refused = await signIn(app, np.email, INITIAL_PASSWORD, attacker);
    expect(refused.statusCode).toBe(429);
    expect(Number(refused.headers["retry-after"])).toBeGreaterThan(0);
    expect(await count("auth_session")).toBe(0);
    // One failure row per verified attempt (SPEC §7), none for the refused one.
    expect(app.recorded.byAction("login_failed")).toHaveLength(30);

    expect((await signIn(app, np.email, INITIAL_PASSWORD, { remoteAddress: "203.0.113.11" })).statusCode).toBe(200);
  });

  it("parallel attempts for many emails from one client verify no more than the budget", async () => {
    const app = await newApp({ authLimits: { signInFailuresPerClient: { max: 5 } } });
    const answers = await Promise.all(
      Array.from({ length: 20 }, (_, i) => signIn(app, `nobody-${i}@office.example.test`, WRONG_PASSWORD)),
    );
    expect(statuses(answers).filter((s) => s === 401)).toHaveLength(5);
    expect(statuses(answers).filter((s) => s === 429)).toHaveLength(15);
    expect(app.recorded.byAction("login_failed")).toHaveLength(5);
  });

  it("X-Forwarded-For from a peer outside TRUST_PROXY does not give a new budget", async () => {
    const app = await newApp({ authLimits: { signInFailuresPerClient: { max: 3 } } });
    for (let i = 0; i < 3; i += 1) {
      const res = await signIn(app, `nobody-${i}@office.example.test`, WRONG_PASSWORD, {
        headers: { "x-forwarded-for": `198.51.100.${i + 1}` },
      });
      expect(res.statusCode).toBe(401);
    }
    const spoofed = await signIn(app, "other@office.example.test", WRONG_PASSWORD, { headers: { "x-forwarded-for": "198.51.100.99" } });
    expect(spoofed.statusCode).toBe(429);
  });

  it("addresses of one IPv6 /64 share a budget and another /64 has its own", async () => {
    const app = await newApp({ authLimits: { signInFailuresPerClient: { max: 3 } } });
    for (let i = 1; i <= 3; i += 1) {
      expect((await signIn(app, `nobody-${i}@office.example.test`, WRONG_PASSWORD, { remoteAddress: `2001:db8:0:1::${i}` })).statusCode).toBe(401);
    }
    expect((await signIn(app, "next@office.example.test", WRONG_PASSWORD, { remoteAddress: "2001:db8:0:1::ff" })).statusCode).toBe(429);
    expect((await signIn(app, np.email, INITIAL_PASSWORD, { remoteAddress: "2001:db8:0:2::1" })).statusCode).toBe(200);
  });
});

describe("addresses that are not internet clients", () => {
  const CADDY = "172.31.250.10";
  const GATEWAY = "172.31.250.1";
  const behindCaddy = () =>
    newApp({
      authLimits: { signInFailuresPerClient: { max: 3 }, resetRequestsPerClient: { max: 2 }, resetConfirmsPerClient: { max: 2 } },
      config: { TRUST_PROXY: [CADDY], PROXY_NETWORK: ["172.31.250.0/24"] },
    });
  const viaCaddy = (clientAddress: string): From => ({ remoteAddress: CADDY, headers: { "x-forwarded-for": clientAddress } });

  it("the bridge gateway forwarded by the proxy neither consumes nor hits the per-address budget, the per-email limit still applies", async () => {
    const app = await behindCaddy();
    for (let i = 0; i < 10; i += 1) {
      expect((await signIn(app, `nobody-${i}@office.example.test`, WRONG_PASSWORD, viaCaddy(GATEWAY))).statusCode).toBe(401);
    }
    // The right password from the same shared address still signs in.
    expect((await signIn(app, np.email, INITIAL_PASSWORD, viaCaddy(GATEWAY))).statusCode).toBe(200);
    // Five failures for one email (SPEC §5.1) still close that email for that address.
    for (let i = 0; i < 5; i += 1) {
      expect((await signIn(app, "target@office.example.test", WRONG_PASSWORD, viaCaddy(GATEWAY))).statusCode).toBe(401);
    }
    expect((await signIn(app, "target@office.example.test", WRONG_PASSWORD, viaCaddy(GATEWAY))).statusCode).toBe(429);
  });

  it("the proxy itself without X-Forwarded-For is no client either, and reset budgets are skipped for it", async () => {
    const app = await behindCaddy();
    for (let i = 0; i < 6; i += 1) {
      expect((await signIn(app, `nobody-${i}@office.example.test`, WRONG_PASSWORD, { remoteAddress: CADDY })).statusCode).toBe(401);
    }
    for (let i = 0; i < 4; i += 1) {
      expect((await post(app, "/auth/request-password-reset", { email: `person-${i}@office.example.test` }, { remoteAddress: CADDY })).statusCode).toBe(200);
      expect((await post(app, "/auth/reset-password", { token: `unknown-token-test-${i}`, newPassword: NEW_PASSWORD }, { remoteAddress: CADDY })).statusCode).toBe(400);
    }
  });

  it("a real client address forwarded by the proxy still has its per-address budget", async () => {
    const app = await behindCaddy();
    for (let i = 0; i < 3; i += 1) {
      expect((await signIn(app, `nobody-${i}@office.example.test`, WRONG_PASSWORD, viaCaddy("203.0.113.30"))).statusCode).toBe(401);
    }
    expect((await signIn(app, np.email, INITIAL_PASSWORD, viaCaddy("203.0.113.30"))).statusCode).toBe(429);
    expect((await signIn(app, np.email, INITIAL_PASSWORD, viaCaddy(GATEWAY))).statusCode).toBe(200);
  });

  it("X-Forwarded-For naming the gateway from a peer outside TRUST_PROXY is ignored and the peer keeps its budget", async () => {
    const app = await behindCaddy();
    const spoofer = (): From => ({ remoteAddress: "203.0.113.40", headers: { "x-forwarded-for": GATEWAY } });
    for (let i = 0; i < 3; i += 1) {
      expect((await signIn(app, `nobody-${i}@office.example.test`, WRONG_PASSWORD, spoofer())).statusCode).toBe(401);
    }
    expect((await signIn(app, "next@office.example.test", WRONG_PASSWORD, spoofer())).statusCode).toBe(429);
  });

  it("logs one warning per process for non-client addresses, without any address in it", async () => {
    const lines: string[] = [];
    const logStream = { write: (line: string) => void lines.push(line) };
    const app = await newApp({
      logStream,
      config: { LOG_LEVEL: "warn", TRUST_PROXY: [CADDY], PROXY_NETWORK: ["172.31.250.0/24"] },
    });
    for (let i = 0; i < 3; i += 1) {
      expect((await signIn(app, `nobody-${i}@office.example.test`, WRONG_PASSWORD, viaCaddy(GATEWAY))).statusCode).toBe(401);
    }
    expect((await signIn(app, "x@office.example.test", WRONG_PASSWORD, viaCaddy("203.0.113.50"))).statusCode).toBe(401);
    const warnings = lines.filter((l) => l.includes("auth.non-client-address"));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).not.toContain(GATEWAY);
    expect(warnings[0]).not.toContain(CADDY);
  });

  it("without TRUST_PROXY and PROXY_NETWORK no address is exempt", async () => {
    const app = await newApp({ authLimits: { signInFailuresPerClient: { max: 3 } } });
    for (let i = 0; i < 3; i += 1) {
      expect((await signIn(app, `nobody-${i}@office.example.test`, WRONG_PASSWORD, { remoteAddress: GATEWAY })).statusCode).toBe(401);
    }
    expect((await signIn(app, "next@office.example.test", WRONG_PASSWORD, { remoteAddress: GATEWAY })).statusCode).toBe(429);
  });
});

describe("password hashing bound", () => {
  it("attempts beyond the hashing capacity answer 429 rate-limited and write no failure row", async () => {
    const app = await newApp({ authLimits: { hashGate: { concurrency: 1, queue: 0 } } });
    const answers = await Promise.all(
      Array.from({ length: 12 }, (_, i) => signIn(app, np.email, WRONG_PASSWORD, { remoteAddress: `192.0.2.${i + 1}` })),
    );
    const refused = answers.filter((r) => r.statusCode === 429);
    expect(statuses(answers).every((s) => s === 401 || s === 429)).toBe(true);
    expect(refused.length).toBeGreaterThan(0);
    expect(refused.every((r) => (r.json() as { code: string }).code === "rate-limited" && Number(r.headers["retry-after"]) > 0)).toBe(true);
    expect(app.recorded.byAction("login_failed")).toHaveLength(answers.length - refused.length);
  });
});

describe("reset budgets per client address", () => {
  it("the 11th reset request from one client within an hour answers 429 whatever the email", async () => {
    const mailer = new CapturingMailer();
    const app = await newApp({ mailer });
    for (let i = 0; i < 10; i += 1) {
      expect((await post(app, "/auth/request-password-reset", { email: `person-${i}@office.example.test` })).statusCode).toBe(200);
    }
    const eleventh = await post(app, "/auth/request-password-reset", { email: np.email });
    expect(eleventh.statusCode).toBe(429);
    expect(mailer.sent).toHaveLength(0);
    expect((await post(app, "/auth/request-password-reset", { email: np.email }, { remoteAddress: "203.0.113.20" })).statusCode).toBe(200);
  });

  it("the 21st reset confirm from one client within an hour answers 429", async () => {
    const app = await newApp();
    for (let i = 0; i < 20; i += 1) {
      const res = await post(app, "/auth/reset-password", { token: `unknown-token-test-${i}`, newPassword: NEW_PASSWORD });
      expect(res.statusCode).toBe(400);
      expect((res.json() as { code: string }).code).toBe("auth.invalid-token");
    }
    expect((await post(app, "/auth/reset-password", { token: "unknown-token-test-x", newPassword: NEW_PASSWORD })).statusCode).toBe(429);
  });
});

describe("outstanding links after a password is set", () => {
  it("a reset through the newer link voids the older invitation link, which can no longer overwrite the password", async () => {
    const mailer = new CapturingMailer();
    const app = await newApp({ mailer });
    expect(await app.authAdmin.sendInvite(np.id)).toEqual({ sent: true });
    const invitation = tokenOf(mailer);
    expect((await post(app, "/auth/request-password-reset", { email: np.email })).statusCode).toBe(200);
    const reset = tokenOf(mailer);
    expect(reset).not.toBe(invitation);

    expect((await post(app, "/auth/reset-password", { token: reset, newPassword: NEW_PASSWORD })).statusCode).toBe(200);
    expect(await count("auth_verification", "value = $1", [np.authUserId])).toBe(0);
    const late = await post(app, "/auth/reset-password", { token: invitation, newPassword: "overwriting-password-test" });
    expect(late.statusCode).toBe(400);
    expect((await signIn(app, np.email, NEW_PASSWORD)).statusCode).toBe(200);
    expect((await signIn(app, np.email, "overwriting-password-test")).statusCode).toBe(401);
    expect(app.recorded.byAction("password_reset")).toHaveLength(1);
  });

  it("a password change voids every outstanding reset and invitation link", async () => {
    const mailer = new CapturingMailer();
    const app = await newApp({ mailer });
    await app.authAdmin.sendInvite(np.id);
    const invitation = tokenOf(mailer);
    const signed = await signIn(app, np.email, INITIAL_PASSWORD);
    expect(signed.statusCode).toBe(200);
    const changed = await app.inject({
      method: "POST",
      url: "/auth/change-password",
      headers: { cookie: cookieOf(signed), origin: WEB_ORIGIN, "content-type": "application/json" },
      payload: { currentPassword: INITIAL_PASSWORD, newPassword: NEW_PASSWORD },
    });
    expect(changed.statusCode).toBe(200);
    expect(await count("auth_verification", "value = $1", [np.authUserId])).toBe(0);
    expect((await post(app, "/auth/reset-password", { token: invitation, newPassword: "overwriting-password-test" })).statusCode).toBe(400);
    expect((await signIn(app, np.email, NEW_PASSWORD)).statusCode).toBe(200);
    expect(app.recorded.byAction("password_change")).toHaveLength(1);
  });

  it("one link used twice at the same moment sets exactly one password", async () => {
    const mailer = new CapturingMailer();
    const app = await newApp({ mailer });
    await post(app, "/auth/request-password-reset", { email: np.email });
    const token = tokenOf(mailer);
    const [a, b] = await Promise.all([
      post(app, "/auth/reset-password", { token, newPassword: "first-parallel-password-test" }),
      post(app, "/auth/reset-password", { token, newPassword: "second-parallel-password-test" }),
    ]);
    expect(statuses([a!, b!]).sort()).toEqual([200, 400]);
    const winner = a!.statusCode === 200 ? "first-parallel-password-test" : "second-parallel-password-test";
    expect((await signIn(app, np.email, winner)).statusCode).toBe(200);
  });

  it("a reset link of a login that was deleted answers 400 and creates nothing", async () => {
    const mailer = new CapturingMailer();
    const app = await newApp({ mailer });
    await post(app, "/auth/request-password-reset", { email: np.email });
    const token = tokenOf(mailer);
    await sql(`update people set auth_user_id = null where id = $1`, [np.id]);
    await sql(`delete from auth_user where id = $1`, [np.authUserId]);
    const res = await post(app, "/auth/reset-password", { token, newPassword: NEW_PASSWORD });
    expect(res.statusCode).toBe(400);
    expect(await count("auth_account")).toBe(0);
  });
});
