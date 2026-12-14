// Wave 1 acceptance tests of password recovery, change and the operator command (SPEC §6, §2.5): reset mails are read
// from a local SMTP sink (SMTP_URL points at it), the auth tables are read and aged with SQL on the real clock, and
// `set-password` runs as a child process with the password on standard input.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createTestApp, truncateAll, type TestApp } from "../helpers/index.js";
import { cliEnv, runCli } from "../helpers/ac/cli.js";
import { bodyWithoutRequestId, signIn, WEB_ORIGIN, withCookie } from "../helpers/ac/http.js";
import {
  count,
  createMatterWorld,
  createOffice,
  INITIAL_PASSWORD,
  INITIAL_PASSWORD_HASH,
  MINUTE,
  sql,
  type Office,
} from "../helpers/ac/office.js";
import { startSmtpSink, type CapturedMail, type SmtpSink } from "../helpers/ac/smtp-sink.js";
import { dataTables, testSchema } from "../setup/pg.js";

const WEB_URL = "https://web.example.test";
const NEW_PASSWORD = "brand-new-password-test-1";
const WRONG_PASSWORD = "not-the-right-password-test";

let sink: SmtpSink;
let office: Office;
const apps: TestApp[] = [];

beforeAll(async () => {
  sink = await startSmtpSink();
});
afterAll(async () => {
  await sink.close();
});
beforeEach(async () => {
  await truncateAll();
  sink.clear();
  office = await createOffice();
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

async function mailApp(): Promise<TestApp> {
  const app = await createTestApp({
    config: {
      SMTP_URL: sink.url,
      PUBLIC_WEB_URL: WEB_URL,
      CORS_ORIGINS: [WEB_ORIGIN],
      MAIL_FROM: "Nomodesk <no-reply@nomodesk.example.test>",
    },
  });
  apps.push(app);
  return app;
}

const post = (app: FastifyInstance, url: string, payload: unknown, remoteAddress?: string) =>
  app.inject({
    method: "POST",
    url,
    headers: { origin: WEB_ORIGIN, "content-type": "application/json" },
    payload: payload as object,
    ...(remoteAddress ? { remoteAddress } : {}),
  });

const requestReset = (app: FastifyInstance, email: string) => post(app, "/auth/request-password-reset", { email });

const resetLink = (mail: CapturedMail): string | undefined => mail.urls.find((u) => u.startsWith(`${WEB_URL}/reset-password`));

function tokenOf(mail: CapturedMail): string {
  const link = resetLink(mail);
  expect(link, "the mail carries a link to the reset page").toBeDefined();
  const url = new URL(link as string);
  return url.searchParams.get("token") ?? decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "");
}

/** Requests a reset for `email` and returns the token from the captured mail. */
async function issueToken(app: FastifyInstance, email: string): Promise<string> {
  const before = sink.mails.length;
  const res = await requestReset(app, email);
  expect(res.statusCode, "the reset request is accepted").toBe(200);
  const mails = await sink.waitFor(before + 1);
  return tokenOf(mails[before] as CapturedMail);
}

describe("AC-AUTH-7: requesting a reset", () => {
  it("AC-AUTH-7: a known and an unknown email get the same 200 answer, exactly one mail is sent, to the known user, with a link on the web reset page", async () => {
    const app = await mailApp();
    const unknown = await requestReset(app, "nobody@office.example.test");
    const known = await requestReset(app, office.np.email);
    expect(unknown.statusCode).toBe(200);
    expect(known.statusCode).toBe(200);
    expect(bodyWithoutRequestId(known)).toEqual(bodyWithoutRequestId(unknown));

    const mails = await sink.waitFor(1);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.to).toEqual([office.np.email]);
    expect(resetLink(mails[0] as CapturedMail)).toBeDefined();
  });
});

describe("AC-AUTH-8: using a reset token", () => {
  it("AC-AUTH-8: the new password signs in, both old sessions answer 401 and the token cannot be used twice", async () => {
    const app = await mailApp();
    const first = await signIn(app, office.np.email, INITIAL_PASSWORD);
    const second = await signIn(app, office.np.email, INITIAL_PASSWORD);
    expect(first.res.statusCode).toBe(200);
    expect(second.res.statusCode).toBe(200);
    expect(await count("auth_session", "user_id = $1", [office.np.authUserId])).toBe(2);

    const token = await issueToken(app, office.np.email);
    const used = await post(app, "/auth/reset-password", { token, newPassword: NEW_PASSWORD });
    expect(used.statusCode).toBe(200);
    expect((await withCookie(app, first.header, "GET", "/me")).statusCode).toBe(401);
    expect((await withCookie(app, second.header, "GET", "/me")).statusCode).toBe(401);
    expect((await signIn(app, office.np.email, NEW_PASSWORD)).res.statusCode).toBe(200);

    const again = await post(app, "/auth/reset-password", { token, newPassword: "yet-another-password-test-1" });
    expect(again.statusCode).toBeGreaterThanOrEqual(400);
    expect(again.statusCode).toBeLessThan(500);
    expect((await signIn(app, office.np.email, "yet-another-password-test-1")).res.statusCode).toBe(401);
  });
});

describe("AC-AUTH-9: token lifetime", () => {
  it("AC-AUTH-9: a token issued 61 minutes ago (real clock) is refused and the old password still works", async () => {
    const app = await mailApp();
    const token = await issueToken(app, office.np.email);
    const issuedAt = new Date(Date.now() - 61 * MINUTE);
    const aged = await sql(
      `update auth_verification set created_at = $1, updated_at = $1, expires_at = $2 returning id`,
      [issuedAt, new Date(issuedAt.getTime() + 60 * MINUTE)],
    );
    expect(aged.length, "the token is stored in auth_verification").toBeGreaterThan(0);

    const used = await post(app, "/auth/reset-password", { token, newPassword: NEW_PASSWORD });
    expect(used.statusCode).toBeGreaterThanOrEqual(400);
    expect(used.statusCode).toBeLessThan(500);
    expect((await signIn(app, office.np.email, INITIAL_PASSWORD)).res.statusCode).toBe(200);
    expect((await signIn(app, office.np.email, NEW_PASSWORD)).res.statusCode).toBe(401);
  });
});

describe("AC-AUTH-10: password length on reset", () => {
  it("AC-AUTH-10: 11 and 129 characters are refused with 400 and change nothing; 12 and 128 are accepted", async () => {
    const lengths = [
      { length: 11, accepted: false },
      { length: 12, accepted: true },
      { length: 128, accepted: true },
      { length: 129, accepted: false },
    ];
    for (const c of lengths) {
      await truncateAll();
      sink.clear();
      office = await createOffice();
      const app = await mailApp();
      const password = `pw-test-${"x".repeat(c.length)}`.slice(0, c.length);
      expect(password).toHaveLength(c.length);
      const token = await issueToken(app, office.np.email);
      const res = await post(app, "/auth/reset-password", { token, newPassword: password });
      if (c.accepted) {
        expect(res.statusCode, `${c.length} characters`).toBe(200);
        expect((await signIn(app, office.np.email, password)).res.statusCode, `${c.length}: new password signs in`).toBe(200);
      } else {
        expect(res.statusCode, `${c.length} characters`).toBe(400);
        expect((await signIn(app, office.np.email, INITIAL_PASSWORD)).res.statusCode, `${c.length}: old password stays`).toBe(200);
      }
    }
  });
});

describe("AC-AUTH-11: changing the password", () => {
  it("AC-AUTH-11: with the right current password the other device is signed out and the new password works; with a wrong one the answer is 400 and nothing changes", async () => {
    const app = await mailApp();
    const deviceA = await signIn(app, office.np.email, INITIAL_PASSWORD);
    const deviceB = await signIn(app, office.np.email, INITIAL_PASSWORD);
    expect(deviceA.res.statusCode).toBe(200);
    expect(deviceB.res.statusCode).toBe(200);

    const wrong = await withCookie(app, deviceA.header, "POST", "/auth/change-password", {
      currentPassword: WRONG_PASSWORD,
      newPassword: NEW_PASSWORD,
    });
    expect(wrong.statusCode).toBe(400);
    expect((await withCookie(app, deviceB.header, "GET", "/me")).statusCode).toBe(200);
    expect((await signIn(app, office.np.email, NEW_PASSWORD)).res.statusCode).toBe(401);
    expect((await signIn(app, office.np.email, INITIAL_PASSWORD)).res.statusCode).toBe(200);

    const right = await withCookie(app, deviceA.header, "POST", "/auth/change-password", {
      currentPassword: INITIAL_PASSWORD,
      newPassword: NEW_PASSWORD,
    });
    expect(right.statusCode).toBe(200);
    expect((await withCookie(app, deviceB.header, "GET", "/me")).statusCode).toBe(401);
    expect((await withCookie(app, deviceA.header, "GET", "/me")).statusCode).toBe(200);
    expect((await signIn(app, office.np.email, NEW_PASSWORD)).res.statusCode).toBe(200);
  });
});

describe("AC-AUTH-12: password storage", () => {
  it("AC-AUTH-12: a password just set is stored as an Argon2id hash and the plain value appears nowhere in the database", async () => {
    const app = await mailApp();
    const signed = await signIn(app, office.np.email, INITIAL_PASSWORD);
    const changed = await withCookie(app, signed.header, "POST", "/auth/change-password", {
      currentPassword: INITIAL_PASSWORD,
      newPassword: NEW_PASSWORD,
    });
    expect(changed.statusCode).toBe(200);

    const rows = await sql<{ password: string | null }>(
      `select password from auth_account where user_id = $1 and provider_id = 'credential'`,
      [office.np.authUserId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.password?.startsWith("$argon2id$")).toBe(true);
    expect(rows[0]?.password).not.toBe(INITIAL_PASSWORD_HASH);

    let occurrences = 0;
    for (const table of await dataTables(testSchema())) {
      occurrences += await count(`"${table}" r`, "strpos(r::text, $1) > 0", [NEW_PASSWORD]);
    }
    expect(occurrences).toBe(0);
  });
});

describe("AC-AUTH-13: reset request throttle", () => {
  it("AC-AUTH-13: the 4th reset request for one email from one IP within an hour answers 429 and sends no mail", async () => {
    const app = await mailApp();
    for (let i = 1; i <= 3; i += 1) {
      const res = await requestReset(app, office.np.email);
      expect(res.statusCode, `request ${i}`).toBe(200);
    }
    await sink.waitFor(3);
    const fourth = await requestReset(app, office.np.email);
    expect(fourth.statusCode).toBe(429);
    expect(sink.mails).toHaveLength(3);
  });
});

describe("AC-MAIL-1: the reset mail", () => {
  it("AC-MAIL-1: the mail is Greek with a plain-text part, links only to the web host and carries no client or matter data", async () => {
    await createMatterWorld(office, "Φ-2026/077", {
      clientName: "Ωμέγα Κατασκευαστική ΑΕ",
      clientShortName: "ΩΜΕΓΑ-ΜΜ",
      title: "Αγωγή αποζημίωσης Ωμέγα-77",
    });
    const app = await mailApp();
    const res = await requestReset(app, office.np.email);
    expect(res.statusCode).toBe(200);
    const [mail] = await sink.waitFor(1);
    expect(mail).toBeDefined();
    const greek = /[Ͱ-Ͽἀ-῿]/;
    expect(mail?.subject).toMatch(greek);
    expect(mail?.text, "a text/plain part exists").not.toBeNull();
    expect(mail?.text).toMatch(greek);

    const urls = mail?.urls ?? [];
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.filter((u) => new URL(u).host !== new URL(WEB_URL).host)).toEqual([]);
    const visible = [mail?.subject, ...(mail?.parts.map((p) => p.text) ?? [])].join("\n");
    for (const secret of ["Ωμέγα Κατασκευαστική", "ΩΜΕΓΑ-ΜΜ", "Αγωγή αποζημίωσης", "Φ-2026/077"]) {
      expect(visible, `the mail does not mention ${secret}`).not.toContain(secret);
    }
  });
});

describe("AC-AUTH-22: the set-password command", () => {
  it("AC-AUTH-22: a 12-character password from standard input is set and signs the old session out; an 11-character one exits non-zero and changes nothing", async () => {
    const app = await createTestApp();
    apps.push(app);
    const twelve = "twelve-chars"; // 12 characters
    const eleven = "eleven-char"; // 11 characters
    expect([twelve.length, eleven.length]).toEqual([12, 11]);
    let current = INITIAL_PASSWORD;

    for (const c of [{ password: twelve, ok: true }, { password: eleven, ok: false }]) {
      const old = await signIn(app, office.np.email, current);
      expect(old.res.statusCode, "the user is signed in before the command").toBe(200);
      const result = await runCli("src/cli/set-password.ts", [office.np.email], cliEnv(), `${c.password}\n`);
      expect(result.output, "the password is never printed or logged").not.toContain(c.password);
      if (c.ok) {
        expect(result.exitCode, "12 characters").toBe(0);
        expect((await withCookie(app, old.header, "GET", "/me")).statusCode).toBe(401);
        expect((await signIn(app, office.np.email, c.password)).res.statusCode).toBe(200);
        current = c.password;
      } else {
        expect(result.exitCode, "11 characters").not.toBe(0);
        expect((await withCookie(app, old.header, "GET", "/me")).statusCode).toBe(200);
        expect((await signIn(app, office.np.email, c.password)).res.statusCode).toBe(401);
        expect((await signIn(app, office.np.email, current)).res.statusCode).toBe(200);
      }
    }
  });
});
