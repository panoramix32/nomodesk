// Integration tests of the user administration on the worker schema: the last-admin guard under two admins acting on
// each other at the same moment, deactivation silencing the calendar feed, the one answer for an invitation to a taken
// e-mail, invitation tokens stored only as hashes and voided by a resend, nothing of an address or token in the logs,
// and the practice and kind scoping of the admin routes. Self-contained (src/ cannot import test/): its own pool on
// DATABASE_URL, which the integration setup points at the worker schema.
import { Writable } from "node:stream";
import type { FastifyInstance, FastifyRequest, LightMyRequestResponse } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import { createClock } from "../../lib/clock.js";
import type { AuthContext } from "../../lib/types.js";
import type { MailMessage } from "../mail/mailer.js";
import { peopleService } from "./service.js";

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
const WEB = "https://web.example.test";

interface World {
  practiceId: string;
  a: string;
  b: string;
  np: string;
  otherPracticeId: string;
  otherPerson: string;
}

/** A user of the practice; an admin gets a login with a password, so the last-admin guard counts her (SPEC §6.1). */
async function person(practiceId: string, name: string, initials: string, isAdmin: boolean, slug: string) {
  const email = `${slug}@office.example.test`;
  const authUserId = isAdmin ? await withPassword(`auth-${slug}`, name, email) : null;
  return one(
    `insert into people (practice_id, kind, full_name, initials, email, is_admin, auth_user_id) values ($1, 'user', $2, $3, $4, $5, $6) returning id`,
    [practiceId, name, initials, email, isAdmin, authUserId],
  );
}

/** A login, and with `password` false an open invitation (a login without a credential account). */
async function withPassword(authUserId: string, name: string, email: string, password = true): Promise<string> {
  await q(`insert into auth_user (id, name, email) values ($1, $2, $3)`, [authUserId, name, email]);
  if (password) {
    await q(
      `insert into auth_account (id, account_id, provider_id, user_id, password) values ($1, $2, 'credential', $2, 'fake-hash-test')`,
      [`acc-${authUserId}`, authUserId],
    );
  }
  return authUserId;
}

async function buildWorld(): Promise<World> {
  await q(`truncate table practices, auth_user, auth_verification restart identity cascade`);
  const practiceId = await one(`insert into practices (name) values ('Γραφείο Α') returning id`);
  const otherPracticeId = await one(`insert into practices (name) values ('Γραφείο Β') returning id`);
  return {
    practiceId,
    a: await person(practiceId, "Άλφα Διαχειρίστρια", "ΑΔ", true, "alfa"),
    b: await person(practiceId, "Βήτα Διαχειριστής", "ΒΔ", true, "vita"),
    np: await person(practiceId, "Νίκος Παπαδάκης", "ΝΠ", false, "np"),
    otherPracticeId,
    otherPerson: await person(otherPracticeId, "Ξένος Χρήστης", "ΞΧ", true, "xenos"),
  };
}

let app: FastifyInstance | null = null;
let world: World;
let audit: Recorder;
let logText = "";
let mails: MailMessage[] = [];

async function start(options: { mail?: boolean; failMail?: boolean } = {}): Promise<FastifyInstance> {
  audit = new Recorder();
  logText = "";
  mails = [];
  const callers: Record<string, AuthContext> = {
    a: { personId: world.a, practiceId: world.practiceId, isAdmin: true, authUserId: "auth-a" },
    b: { personId: world.b, practiceId: world.practiceId, isAdmin: true, authUserId: "auth-b" },
    np: { personId: world.np, practiceId: world.practiceId, isAdmin: false, authUserId: "auth-np" },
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
    config: { LOG_LEVEL: "debug", PUBLIC_WEB_URL: WEB, PUBLIC_API_URL: "https://api.example.test" },
    logStream,
    mailer: {
      enabled: options.mail === true,
      send: async (message: MailMessage) => {
        if (options.failMail === true) throw Object.assign(new Error("mail server refused"), { code: "EENVELOPE" });
        mails.push(message);
      },
    },
    sessionResolver: async (request: FastifyRequest) => {
      const name = request.headers[HEADER];
      return typeof name === "string" ? (callers[name] ?? null) : null;
    },
  });
  return app;
}

const as = (who: string) => ({ [HEADER]: who });
const send = (a: FastifyInstance, who: string, method: "GET" | "POST" | "PATCH", url: string, payload?: object) =>
  a.inject({ method, url, headers: as(who), ...(payload ? { payload } : {}) });

const withoutRequestId = (res: LightMyRequestResponse) => {
  const { requestId: _requestId, ...rest } = res.json() as Record<string, unknown>;
  return rest;
};

const activeAdmins = async () =>
  Number(
    (
      await q<{ n: string }>(`select count(*)::text as n from people where practice_id = $1 and is_admin and active`, [
        world.practiceId,
      ])
    )[0]?.n,
  );

beforeEach(async () => {
  world = await buildWorld();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("the last-admin guard under concurrency", () => {
  for (const [label, change] of [
    ["deactivate", { active: false }],
    ["demote", { isAdmin: false }],
  ] as const) {
    it(`two admins who ${label} each other at the same moment leave exactly one active admin`, async () => {
      const a = await start();
      for (let round = 0; round < 5; round += 1) {
        await q(`update people set is_admin = true, active = true where id = any($1)`, [[world.a, world.b]]);
        const [first, second] = await Promise.all([
          send(a, "a", "PATCH", `/users/${world.b}`, change),
          send(a, "b", "PATCH", `/users/${world.a}`, change),
        ]);
        expect([first.statusCode, second.statusCode].sort(), `round ${round}`).toEqual([200, 409]);
        const refused = first.statusCode === 409 ? first : second;
        expect(refused.json()).toMatchObject({ code: "people.last-admin" });
        expect(await activeAdmins(), `round ${round}`).toBe(1);
      }
    });
  }

  it("lets an admin step down while another active admin remains, and refuses the last one", async () => {
    const a = await start();
    expect((await send(a, "a", "PATCH", `/users/${world.a}`, { isAdmin: false })).statusCode).toBe(200);
    const last = await send(a, "b", "PATCH", `/users/${world.b}`, { active: false });
    expect(last.statusCode).toBe(409);
    expect(await activeAdmins()).toBe(1);
    // An inactive admin does not count: B stays the last active one.
    await q(`update people set is_admin = true, active = false where id = $1`, [world.a]);
    expect((await send(a, "b", "PATCH", `/users/${world.b}`, { isAdmin: false })).statusCode).toBe(409);
  });
});

describe("deactivation", () => {
  it("silences the user's calendar feed and ends the user's sessions", async () => {
    const a = await start();
    const created = await send(a, "np", "POST", "/me/calendar-feed");
    expect(created.statusCode).toBe(201);
    const path = new URL((created.json() as { url: string }).url).pathname;
    expect((await a.inject({ method: "GET", url: path })).statusCode).toBe(200);

    const authUserId = "auth-np-real";
    await q(`insert into auth_user (id, name, email) values ($1, 'Νίκος', 'np-login@office.example.test')`, [
      authUserId,
    ]);
    await q(`update people set auth_user_id = $1 where id = $2`, [authUserId, world.np]);
    await q(
      `insert into auth_session (id, token, user_id, expires_at) values ('s1', 'fake-session-token-test', $1, now() + interval '1 hour')`,
      [authUserId],
    );

    const feedId = await one(`select id from calendar_feeds where person_id = $1`, [world.np]);
    audit.entries = [];
    const res = await send(a, "a", "PATCH", `/users/${world.np}`, { active: false });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ active: false });
    expect(audit.entries, "the feed revocation, then the one row of the person change").toEqual([
      expect.objectContaining({
        practiceId: world.practiceId,
        actorPersonId: world.a,
        action: "feed_revoke",
        entityType: "calendar_feed",
        entityId: feedId,
        meta: { count: 1 },
      }),
      expect.objectContaining({
        actorPersonId: world.a,
        action: "deactivate",
        entityType: "person",
        entityId: world.np,
        meta: { fields: ["active"] },
      }),
    ]);
    expect((await a.inject({ method: "GET", url: path })).statusCode, "the feed of an inactive person").toBe(404);
    expect(await q(`select id from auth_session where user_id = $1`, [authUserId])).toEqual([]);
    expect(await q(`select id from calendar_feeds where person_id = $1`, [world.np]), "the feed row is gone").toEqual(
      [],
    );

    expect((await send(a, "a", "PATCH", `/users/${world.np}`, { active: true })).statusCode).toBe(200);
    expect((await a.inject({ method: "GET", url: path })).statusCode, "the old URL after reactivation").toBe(404);
    const status = await send(a, "np", "GET", "/me/calendar-feed");
    expect(status.json(), "the reactivated user has no feed").toMatchObject({ active: false, createdAt: null });
  });

  it("writes only the person's row when the deactivated user had no feed, and leaves other feeds alone", async () => {
    const a = await start();
    expect((await send(a, "b", "POST", "/me/calendar-feed")).statusCode).toBe(201);
    audit.entries = [];
    expect((await send(a, "a", "PATCH", `/users/${world.np}`, { active: false })).statusCode).toBe(200);
    expect(audit.entries).toEqual([expect.objectContaining({ action: "deactivate", entityId: world.np })]);
    expect(await q(`select person_id from calendar_feeds`)).toEqual([{ person_id: world.b }]);
  });

  it("removes nothing and writes nothing when a refused deactivation rolls back", async () => {
    const a = await start();
    await q(`update people set is_admin = false where id = $1`, [world.b]);
    expect((await send(a, "a", "POST", "/me/calendar-feed")).statusCode).toBe(201);
    audit.entries = [];
    const last = await send(a, "a", "PATCH", `/users/${world.a}`, { active: false });
    expect(last.statusCode).toBe(409);
    expect(audit.entries).toEqual([]);
    expect(await q(`select person_id from calendar_feeds`)).toEqual([{ person_id: world.a }]);
  });
});

describe("the invitation mail after the commit", () => {
  /** An invited user with an open invitation (a login without a password), as POST /users leaves one. */
  async function invitedUser(a: FastifyInstance): Promise<string> {
    const res = await send(a, "a", "POST", "/users", {
      fullName: "Γιώργος Δήμου",
      email: "g.dimou@office.example.test",
    });
    expect(res.statusCode).toBe(201);
    return (res.json() as { user: { id: string } }).user.id;
  }
  const counting = () => {
    const calls: string[] = [];
    const sender = async (personId: string) => {
      calls.push(personId);
      return { sent: true };
    };
    return { calls, sender };
  };

  it("sends nothing when a deactivation committed after the invitation", async () => {
    const a = await start({ mail: true });
    const userId = await invitedUser(a);
    expect((await send(a, "a", "PATCH", `/users/${userId}`, { active: false })).statusCode).toBe(200);
    const { calls, sender } = counting();
    expect(await peopleService.sendInviteIfActive(a.db, world.practiceId, userId, sender)).toBe(false);
    expect(calls).toEqual([]);
  });

  it("waits for a deactivation in progress and then sends nothing", async () => {
    const a = await start({ mail: true });
    const userId = await invitedUser(a);
    const deactivation = await pool.connect();
    try {
      await deactivation.query("begin");
      await deactivation.query(`select id from people where id = $1 for update`, [userId]);
      await deactivation.query(`update people set active = false where id = $1`, [userId]);
      const { calls, sender } = counting();
      const pid = (await deactivation.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]?.pid;
      const pending = peopleService.sendInviteIfActive(a.db, world.practiceId, userId, sender);
      // The mail's re-check is blocked on the deactivation's row lock before the deactivation commits.
      const blockedBy = async () =>
        Number(
          (
            await q<{ n: number }>(
              `select count(*)::int as n from pg_stat_activity where $1 = any(pg_blocking_pids(pid))`,
              [pid],
            )
          )[0]?.n,
        );
      for (let i = 0; i < 500 && (await blockedBy()) === 0; i += 1);
      expect(await blockedBy(), "the re-check waits for the deactivation").toBe(1);
      expect(calls).toEqual([]);
      await deactivation.query("commit");
      expect(await pending).toBe(false);
      expect(calls).toEqual([]);
    } finally {
      deactivation.release();
    }
  });

  it("holds the person row while the link is mailed, so a deactivation starting then waits for it", async () => {
    const a = await start({ mail: true });
    const userId = await invitedUser(a);
    const lockErrors: string[] = [];
    const sender = async () => {
      const probe = await pool.connect();
      try {
        await probe.query("begin");
        await probe.query(`select id from people where id = $1 for update nowait`, [userId]);
      } catch (error) {
        lockErrors.push((error as { code?: string }).code ?? "unknown");
      } finally {
        await probe.query("rollback");
        probe.release();
      }
      return { sent: true };
    };
    expect(await peopleService.sendInviteIfActive(a.db, world.practiceId, userId, sender)).toBe(true);
    expect(lockErrors, "lock_not_available while the mail goes out").toEqual(["55P03"]);
  });

  it("answers the resend of a user deactivated before its transaction with 404 and mails nothing", async () => {
    const a = await start({ mail: true });
    const userId = await invitedUser(a);
    expect(mails).toHaveLength(1);
    expect((await send(a, "a", "PATCH", `/users/${userId}`, { active: false })).statusCode).toBe(200);
    expect((await send(a, "a", "POST", `/users/${userId}/resend-invite`)).statusCode).toBe(404);
    expect(mails).toHaveLength(1);
  });

  it("answers the invitation with inviteSent false when the mail server refuses it, the user kept", async () => {
    const a = await start({ mail: true, failMail: true });
    const res = await send(a, "a", "POST", "/users", { fullName: "Άννα Δήμου", email: "a.dimou@office.example.test" });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ inviteSent: false, user: { invitePending: true } });
  });
});

describe("invitations", () => {
  it("answers one identical 409 for an e-mail held by an active user, an inactive user or a login, whatever its case", async () => {
    const a = await start();
    await q(`update people set active = false where id = $1`, [world.b]);
    await q(`insert into auth_user (id, name, email) values ('auth-x', 'Χ', 'login.only@office.example.test')`);
    const invite = (email: string) => send(a, "a", "POST", "/users", { fullName: "Νέος Χρήστης", email });
    const answers = await Promise.all(
      ["np@office.example.test", "Vita@Office.example.test", "Login.Only@office.example.test"].map((email) =>
        invite(email),
      ),
    );
    for (const res of answers) expect(res.statusCode).toBe(409);
    const bodies = answers.map(withoutRequestId);
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[2]).toEqual(bodies[0]);
    expect(audit.entries).toEqual([]);
    expect(await q(`select id from people where full_name = 'Νέος Χρήστης'`)).toEqual([]);
  });

  it("stores only a hash of the token, voids the old link on resend, and logs no address, link or token", async () => {
    const a = await start({ mail: true });
    const email = "giorgos.dimou@office.example.test";
    const res = await send(a, "a", "POST", "/users", { fullName: "Γιώργος Δήμου", email, defaultRateCents: 9000 });
    expect(res.statusCode).toBe(201);
    const body = res.json() as { user: { id: string; invitePending: boolean; initials: string }; inviteSent: boolean };
    expect(body).toMatchObject({ inviteSent: true, user: { invitePending: true, initials: "ΓΔ" } });
    expect(audit.entries).toHaveLength(1);
    expect(JSON.stringify(audit.entries)).not.toContain(email);
    expect(mails).toHaveLength(1);
    const firstToken = new URL((mails[0]?.data as { url: string }).url).searchParams.get("token") as string;
    expect(firstToken.length).toBeGreaterThanOrEqual(32);

    const rows = await q<{ identifier: string; value: string }>(`select identifier, value from auth_verification`);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.identifier).not.toContain(firstToken);

    expect((await send(a, "a", "POST", `/users/${body.user.id}/resend-invite`)).statusCode).toBe(204);
    expect(mails).toHaveLength(2);
    const secondToken = new URL((mails[1]?.data as { url: string }).url).searchParams.get("token") as string;
    expect(secondToken).not.toBe(firstToken);
    const after = await q<{ identifier: string }>(`select identifier from auth_verification`);
    expect(after, "only the newest link is valid").toHaveLength(1);
    expect(after[0]?.identifier).not.toBe(rows[0]?.identifier);
    expect(audit.entries.at(-1)).toMatchObject({
      action: "resend_invite",
      entityType: "person",
      entityId: body.user.id,
    });

    for (const secret of [email, firstToken, secondToken, "reset-password?"]) expect(logText).not.toContain(secret);
  });

  it("refuses a resend for a user who already set a password or is not a user of the practice", async () => {
    const a = await start({ mail: true });
    await q(`insert into auth_user (id, name, email) values ('auth-np', 'Νίκος', 'np.login@office.example.test')`);
    await q(
      `insert into auth_account (id, account_id, provider_id, user_id, password) values ('acc', 'auth-np', 'credential', 'auth-np', 'fake-hash-test')`,
    );
    await q(`update people set auth_user_id = 'auth-np' where id = $1`, [world.np]);
    for (const target of [world.np, world.otherPerson]) {
      expect((await send(a, "a", "POST", `/users/${target}/resend-invite`)).statusCode).toBe(404);
    }
    expect(mails).toEqual([]);
  });
});

describe("scope of the admin routes", () => {
  it("answers 403 to a non-admin on GET /users and 404 for a person of another practice or of the other kind", async () => {
    const a = await start();
    expect((await send(a, "np", "GET", "/users")).statusCode).toBe(403);
    const list = await send(a, "a", "GET", "/users");
    expect(list.statusCode).toBe(200);
    const listed = list.json() as { users: { id: string; invitePending: boolean }[]; externals: unknown[] };
    expect(listed.users.map((u) => u.id)).not.toContain(world.otherPerson);
    expect(listed.users.every((u) => u.invitePending === false)).toBe(true);
    expect(audit.entries.at(-1)).toMatchObject({ action: "view", entityType: "users", meta: { count: 3 } });

    expect((await send(a, "a", "PATCH", `/users/${world.otherPerson}`, { defaultRateCents: 1 })).statusCode).toBe(404);
    expect((await send(a, "a", "PATCH", `/externals/${world.np}`, { fullName: "Χ" })).statusCode).toBe(404);
    const external = await send(a, "a", "POST", "/externals", {
      fullName: "Μαρίνα Κώστα",
      roleTitle: "Συμβολαιογράφος",
    });
    expect(external.statusCode).toBe(201);
    const externalId = (external.json() as { id: string }).id;
    expect(external.json()).toMatchObject({ kind: "external", isAdmin: false, defaultRateCents: 0, initials: "ΜΚ" });
    expect(await q(`select auth_user_id from people where id = $1`, [externalId])).toEqual([{ auth_user_id: null }]);
    expect((await send(a, "a", "PATCH", `/users/${externalId}`, { isAdmin: true })).statusCode).toBe(404);
  });

  it("writes no row for an edit that changes nothing and a rate_change row for a new rate", async () => {
    const a = await start();
    audit.entries = [];
    expect((await send(a, "a", "PATCH", `/users/${world.np}`, { fullName: "Νίκος Παπαδάκης" })).statusCode).toBe(200);
    expect(audit.entries).toEqual([]);
    const res = await send(a, "a", "PATCH", `/users/${world.np}`, {
      defaultRateCents: 12_500,
      roleTitle: "Συνεργάτης",
    });
    expect(res.json()).toMatchObject({ defaultRateCents: 12_500, roleTitle: "Συνεργάτης", invitePending: false });
    expect(audit.entries).toEqual([
      expect.objectContaining({
        action: "rate_change",
        entityType: "person",
        entityId: world.np,
        meta: { fields: ["roleTitle", "defaultRateCents"] },
      }),
    ]);
  });
});

/** Active admins of the practice whose login has a password: the ones who can still sign in. */
const adminsWhoCanSignIn = async () =>
  Number(
    (
      await q<{ n: string }>(
        `select count(*)::text as n from people p join auth_account ac on ac.user_id = p.auth_user_id and ac.provider_id = 'credential'
         where p.practice_id = $1 and p.is_admin and p.active`,
        [world.practiceId],
      )
    )[0]?.n,
  );

const remove = (a: FastifyInstance, who: string, personId: string) =>
  a.inject({ method: "DELETE", url: `/users/${personId}`, headers: as(who) });

describe("the last-admin guard counts only admins who can sign in", () => {
  /** B keeps the admin flag but loses her password: her login becomes an open invitation. */
  const bWithoutPassword = () => q(`delete from auth_account where user_id = 'auth-vita'`);
  const peopleDigest = () => q(`select id, is_admin, active, auth_user_id from people order by id`);

  it("refuses A's demotion, deactivation and removal of herself while B's invitation is open, and allows it once B set a password", async () => {
    const a = await start();
    await bWithoutPassword();
    const before = await peopleDigest();
    for (const [label, run] of [
      ["demotion", () => send(a, "a", "PATCH", `/users/${world.a}`, { isAdmin: false })],
      ["deactivation", () => send(a, "a", "PATCH", `/users/${world.a}`, { active: false })],
      ["removal", () => remove(a, "a", world.a)],
    ] as const) {
      const res = await run();
      expect(res.statusCode, label).toBe(409);
      expect(res.json(), label).toMatchObject({ code: "people.last-admin" });
      expect(await peopleDigest(), label).toEqual(before);
    }
    expect(audit.entries).toEqual([]);

    // B sets her password: her login now has a credential account and she counts.
    await q(
      `insert into auth_account (id, account_id, provider_id, user_id, password) values ('acc-b-new', 'auth-vita', 'credential', 'auth-vita', 'fake-hash-test')`,
    );
    expect((await send(a, "a", "PATCH", `/users/${world.a}`, { isAdmin: false })).statusCode).toBe(200);
    expect(await adminsWhoCanSignIn()).toBe(1);
  });

  it("refuses the removal of the last admin with a password while another admin has no login at all", async () => {
    const a = await start();
    await q(`update people set auth_user_id = null where id = $1`, [world.b]);
    const res = await remove(a, "a", world.a);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: "people.last-admin" });
    expect(await q(`select active, auth_user_id from people where id = $1`, [world.a])).toEqual([
      { active: true, auth_user_id: "auth-alfa" },
    ]);
  });

  it("deactivates a user who is no admin while an admin who can sign in remains", async () => {
    const a = await start();
    expect((await send(a, "a", "PATCH", `/users/${world.np}`, { active: false })).statusCode).toBe(200);
  });

  it("one admin clearing the other's flag while the other removes her: one wins, the other answers 409, an admin with a password is left", async () => {
    for (let round = 0; round < 4; round += 1) {
      world = await buildWorld();
      const a = await start();
      const [demote, removal] = await Promise.all([
        send(a, "a", "PATCH", `/users/${world.b}`, { isAdmin: false }),
        remove(a, "b", world.a),
      ]);
      const codes = [demote.statusCode, removal.statusCode];
      expect(codes.includes(409), `round ${round}: ${codes.join(",")}`).toBe(true);
      expect(
        codes.filter((c) => c !== 409),
        `round ${round}: ${codes.join(",")}`,
      ).toHaveLength(1);
      const refused = demote.statusCode === 409 ? demote : removal;
      expect(refused.json()).toMatchObject({ code: "people.last-admin" });
      expect(await adminsWhoCanSignIn(), `round ${round}`).toBe(1);
      await app?.close();
      app = null;
    }
  });
});

describe("a removed person stays removed", () => {
  const record = (id: string) => q(`select is_admin, active, auth_user_id, role_title from people where id = $1`, [id]);

  it("refuses active or admin for a removed user with 409 person.removed and writes nothing, other fields stay editable", async () => {
    const a = await start();
    await q(`update people set is_admin = true where id = $1`, [world.np]);
    expect((await remove(a, "a", world.np)).statusCode).toBe(204);
    const removed = await record(world.np);
    audit.entries = [];
    for (const change of [
      { active: true },
      { isAdmin: true },
      { active: true, isAdmin: false },
      { isAdmin: true, active: false },
    ]) {
      const res = await send(a, "a", "PATCH", `/users/${world.np}`, change);
      expect(res.statusCode, JSON.stringify(change)).toBe(409);
      expect(res.json()).toMatchObject({ code: "person.removed" });
      expect(await record(world.np)).toEqual(removed);
    }
    expect(audit.entries).toEqual([]);
    expect((await send(a, "a", "PATCH", `/users/${world.np}`, { active: false, isAdmin: false })).statusCode).toBe(200);
    expect(audit.entries).toEqual([]);
    expect((await send(a, "a", "PATCH", `/users/${world.np}`, { office: "Πειραιάς" })).statusCode).toBe(200);
    expect(audit.entries).toHaveLength(1);
  });

  it("lets a user who was only deactivated, still holding a login, be made active and admin again", async () => {
    const a = await start();
    expect((await send(a, "a", "PATCH", `/users/${world.b}`, { active: false })).statusCode).toBe(200);
    const res = await send(a, "a", "PATCH", `/users/${world.b}`, { active: true, isAdmin: true });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ active: true, isAdmin: true });
  });

  it("lets an invited user who has not set a password be given the admin flag, without counting him", async () => {
    const a = await start({ mail: true });
    const invited = await send(a, "a", "POST", "/users", {
      fullName: "Άννα Δήμου",
      email: "a.dimou@office.example.test",
    });
    const userId = (invited.json() as { user: { id: string } }).user.id;
    const res = await send(a, "a", "PATCH", `/users/${userId}`, { isAdmin: true });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ isAdmin: true, invitePending: true });
    expect(await adminsWhoCanSignIn()).toBe(2);
  });

  it("leaves external associates alone: one without a login is made active again", async () => {
    const a = await start();
    const created = await send(a, "a", "POST", "/externals", { fullName: "Εξωτερικός Συνεργάτης", active: false });
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { id: string }).id;
    const res = await a.inject({
      method: "PATCH",
      url: `/externals/${id}`,
      headers: as("a"),
      payload: { fullName: "Εξωτερικός Συνεργάτης", active: true },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ active: true });
  });
});

describe("a resend that the mail server does not take", () => {
  it("answers 502 mail.failed with nothing of the server's text, keeps the resend row, and a later resend works", async () => {
    const options = { mail: true, failMail: false };
    const a = await start(options);
    const email = "eleni.dimou@office.example.test";
    const invited = await send(a, "a", "POST", "/users", { fullName: "Ελένη Δήμου", email });
    const userId = (invited.json() as { user: { id: string } }).user.id;
    expect(mails).toHaveLength(1);
    audit.entries = [];

    options.failMail = true;
    const failed = await send(a, "a", "POST", `/users/${userId}/resend-invite`);
    expect(failed.statusCode).toBe(502);
    expect(String(failed.headers["content-type"])).toMatch(/^application\/problem\+json/);
    expect(failed.json()).toMatchObject({ status: 502, code: "mail.failed" });
    expect(failed.body).not.toContain("mail server refused");
    expect(audit.entries.map((e) => e.action)).toEqual(["resend_invite"]);
    expect(logText).not.toContain("mail server refused");
    expect(logText).not.toContain(email);
    expect(logText).not.toContain("reset-password?");

    options.failMail = false;
    expect((await send(a, "a", "POST", `/users/${userId}/resend-invite`)).statusCode).toBe(204);
    expect(mails).toHaveLength(2);
  });

  it("keeps answering the first invitation 201 with inviteSent false when the mail fails", async () => {
    const a = await start({ mail: true, failMail: true });
    const res = await send(a, "a", "POST", "/users", {
      fullName: "Πέτρος Δήμου",
      email: "p.dimou@office.example.test",
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ inviteSent: false });
  });
});
