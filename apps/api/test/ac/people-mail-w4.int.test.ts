// Wave 4 acceptance tests of the people and mail rules (SPEC §6, §6.1, §7, ADR-36): a removed person stays removed, the last
// admin is counted only when her login has a password, and a resend that the mail server does not take answers 502 with
// the code mail.failed. Flows that sign users in use real sessions (Better Auth); mail goes to a local SMTP sink, never to a
// third party, and the failing mailer is a test double that wraps the real one.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { InviteUserResponse } from "@nomodesk/shared";
import type { TestApp } from "../helpers/index.js";
import { captureLogs } from "../helpers/index.js";
import { signIn, WEB_ORIGIN } from "../helpers/ac/http.js";
import { INITIAL_PASSWORD, sql } from "../helpers/ac/office.js";
import { startSmtpSink, type SmtpSink } from "../helpers/ac/smtp-sink.js";
import { body, problemOf } from "../helpers/ac/wave2.js";
import { digestTables, tokenOfMail, WEB_URL } from "../helpers/ac/wave3-office.js";
import { authWorldW4 } from "../helpers/ac/wave4.js";
import { resolveMailer, type Mailer, type MailMessage } from "../../src/modules/mail/mailer.js";

const apps: TestApp[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

let sink: SmtpSink;
beforeAll(async () => {
  sink = await startSmtpSink();
});
afterAll(async () => {
  await sink.close();
});

const MAIL_CONFIG = () => ({ SMTP_URL: sink.url, MAIL_FROM: "Nomodesk <no-reply@nomodesk.example.test>" });
const NEW_PASSWORD = "twelve-chars";
const postJson = (app: TestApp, url: string, payload: unknown) =>
  app.inject({ method: "POST", url, headers: { origin: WEB_ORIGIN, "content-type": "application/json" }, payload: payload as object });

const INVITE = { fullName: "Νίκος Κωστόπουλος", email: "nk@office.example.test", roleTitle: "Δικηγόρος", defaultRateCents: 9000 };

describe("AC-ADMIN-15: a removed person stays removed", () => {
  it("AC-ADMIN-15: after MT removes TL, active true, isAdmin true and both answer 409 person.removed with the record and the audit log unchanged, a new role title answers 200 and changes only that, and his former address still cannot sign in", async () => {
    const w = await authWorldW4();
    apps.push(w.app);
    const tl = w.office.tl;
    expect((await w.api("mt", "DELETE", `/users/${tl.id}`)).statusCode, "MT removes TL").toBe(204);
    const record = async () => (await sql<Record<string, unknown>>(`select * from people where id = $1`, [tl.id]))[0] as Record<string, unknown>;
    const removed = await record();
    expect(removed, "his person record is inactive and has no login").toMatchObject({ active: false, auth_user_id: null });
    const audit = w.app.recordedAudit;
    audit?.clear();

    const refused = [
      ["active: true", { active: true }],
      ["isAdmin: true", { isAdmin: true }],
      ["active: true and isAdmin: true", { active: true, isAdmin: true }],
    ] as const;
    for (const [name, patch] of refused) {
      const res = await w.api("mt", "PATCH", `/users/${tl.id}`, patch);
      expect(res.statusCode, name).toBe(409);
      expect(problemOf(res).code, name).toBe("person.removed");
      expect(await record(), `${name}: no column of his record changed`).toEqual(removed);
      expect(audit?.entries.length, `${name}: 0 audit rows`).toBe(0);
    }

    const rectified = await w.api("mt", "PATCH", `/users/${tl.id}`, { roleTitle: "Πρώην συνεργάτης" });
    expect(rectified.statusCode, "a role title is still editable").toBe(200);
    const after = await record();
    const { role_title: _role, updated_at: _updated, ...rest } = after;
    const { role_title: _roleBefore, updated_at: _updatedBefore, ...restBefore } = removed;
    expect(after.role_title).toBe("Πρώην συνεργάτης");
    expect(rest, "only the role title changed").toEqual(restBefore);

    const again = await signIn(w.app, tl.email, INITIAL_PASSWORD);
    expect(again.res.statusCode, "his former address").toBe(401);
  });
});

describe("AC-ADMIN-16: the last admin who can sign in", () => {
  const attempts = (w: Awaited<ReturnType<typeof authWorldW4>>) => {
    const mt = w.office.mt.id;
    return [
      ["clears her own admin flag", () => w.api("mt", "PATCH", `/users/${mt}`, { isAdmin: false })],
      ["deactivates herself", () => w.api("mt", "PATCH", `/users/${mt}`, { active: false })],
      ["removes her own user", () => w.api("mt", "DELETE", `/users/${mt}`)],
    ] as const;
  };
  const loginState = async () => ({
    tables: await digestTables(["people", "auth_user", "auth_account"]),
    sessions: await sql(`select id, user_id from auth_session order by id`),
  });

  it("AC-ADMIN-16: a second admin who has no login does not count: each of MT's three requests answers 409 people.last-admin and nothing changes", async () => {
    const w = await authWorldW4();
    apps.push(w.app);
    await sql(
      `insert into people (practice_id, kind, full_name, initials, role_title, office, email, default_rate_cents, is_admin, active, auth_user_id)
       values ($1, 'user', 'Δεύτερος διαχειριστής', 'ΔΔ', 'Εταίρος', 'Κέντρο', 'second@office.example.test', 0, true, true, null)`,
      [w.office.practiceId],
    );
    const before = await loginState();
    for (const [name, run] of attempts(w)) {
      const res = await run();
      expect(res.statusCode, `MT ${name}`).toBe(409);
      expect(problemOf(res).code, `MT ${name}`).toBe("people.last-admin");
      expect(await loginState(), `nothing changed after MT ${name}`).toEqual(before);
    }
  });

  it("AC-ADMIN-16: an invited admin who has not set a password does not count: each request answers 409 people.last-admin, and once NK has set a password of 12 characters through his link MT may clear her own flag", async () => {
    const w = await authWorldW4({ config: MAIL_CONFIG() });
    apps.push(w.app);
    sink.clear();
    const invited = await w.api("mt", "POST", "/users", { ...INVITE, isAdmin: true });
    expect(invited.statusCode).toBe(201);
    expect(body<InviteUserResponse>(invited).user).toMatchObject({ isAdmin: true, invitePending: true });
    const mails = await sink.waitFor(1, 3000).catch(() => sink.mails);
    expect(mails, "NK's invitation was mailed").toHaveLength(1);

    const before = await loginState();
    for (const [name, run] of attempts(w)) {
      const res = await run();
      expect(res.statusCode, `MT ${name}`).toBe(409);
      expect(problemOf(res).code, `MT ${name}`).toBe("people.last-admin");
      expect(await loginState(), `nothing changed after MT ${name}`).toEqual(before);
    }

    const set = await postJson(w.app, "/auth/reset-password", { token: tokenOfMail(mails[0]!), newPassword: NEW_PASSWORD });
    expect(set.statusCode, "NK sets a password through his invitation link").toBe(200);
    const [first] = attempts(w);
    expect((await first[1]()).statusCode, "MT clears her own flag once NK can sign in").toBe(200);
  });
});

describe("AC-ADMIN-17: a resend that the mail server does not take", () => {
  it("AC-ADMIN-17: the failed resend answers 502 problem+json mail.failed without a stack trace, voids the old link, writes one resend_invite row and no address or link to the logs, and the next resend answers 204 with one mail whose link sets a password once", async () => {
    const logs = captureLogs();
    const real = resolveMailer({ SMTP_URL: sink.url, MAIL_FROM: "Nomodesk <no-reply@nomodesk.example.test>" });
    let failNext = false;
    const mailer: Pick<Mailer, "send" | "enabled"> = {
      enabled: true,
      send: async (message: MailMessage) => {
        if (failNext) {
          failNext = false;
          throw new Error("554 mailbox unavailable, detail-of-the-mail-server");
        }
        await real.send(message);
      },
    };
    const w = await authWorldW4({ mailer, logStream: logs.stream });
    apps.push(w.app);
    sink.clear();

    const invited = await w.api("mt", "POST", "/users", INVITE);
    expect(invited.statusCode).toBe(201);
    const personId = body<InviteUserResponse>(invited).user.id;
    const firstMails = await sink.waitFor(1, 3000).catch(() => sink.mails);
    expect(firstMails, "the invitation mail").toHaveLength(1);
    const l1 = tokenOfMail(firstMails[0]!);
    sink.clear();
    const audit = w.app.recordedAudit;
    audit?.clear();

    failNext = true;
    const failed = await w.api("mt", "POST", `/users/${personId}/resend-invite`);
    expect(failed.statusCode, "the mail server does not take the mail").toBe(502);
    expect(String(failed.headers["content-type"]), "problem+json").toMatch(/^application\/problem\+json/);
    expect(problemOf(failed).code).toBe("mail.failed");
    expect(failed.body, "no stack trace and nothing of the server's text").not.toMatch(/\n\s+at |stack|detail-of-the-mail-server/);
    const stale = await postJson(w.app, "/auth/reset-password", { token: l1, newPassword: NEW_PASSWORD });
    expect(stale.statusCode, "the earlier link L1 is refused from then on").toBeGreaterThanOrEqual(400);
    expect(stale.statusCode).toBeLessThan(500);
    expect(audit?.byAction("resend_invite"), "one resend_invite row for the first call").toHaveLength(1);
    expect(logs.text(), "no log line holds his address").not.toContain(INVITE.email);
    expect(logs.text(), "no log line holds a link").not.toContain(WEB_URL);
    expect(logs.text(), "no log line holds the token").not.toContain(l1);
    expect(sink.mails, "nothing was mailed by the failed call").toHaveLength(0);

    const second = await w.api("mt", "POST", `/users/${personId}/resend-invite`);
    expect(second.statusCode, "the mailer works again").toBe(204);
    const mails = await sink.waitFor(1, 3000).catch(() => sink.mails);
    expect(mails, "exactly one mail was captured").toHaveLength(1);
    const l2 = tokenOfMail(mails[0]!);
    expect((await postJson(w.app, "/auth/reset-password", { token: l2, newPassword: NEW_PASSWORD })).statusCode, "its link sets a password").toBe(200);
    const reused = await postJson(w.app, "/auth/reset-password", { token: l2, newPassword: "another-twelve-chars" });
    expect(reused.statusCode, "once").toBeGreaterThanOrEqual(400);
    expect(logs.text(), "no log line holds his address after the second call either").not.toContain(INVITE.email);
  });
});
