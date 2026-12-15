// Wave 3 acceptance tests of administration (SPEC §4.4, §6, §6.1): categories, template validation and the review mark,
// invitations with and without mail, deactivation, and the last-admin guard. Flows that sign users in use real sessions
// (Better Auth) and the reset page contract of wave 1; mail is read from a local SMTP sink, never sent anywhere.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Category, MatterPageResponse, PeopleListResponse, Template, TimelineResponse, TodayResponse, InviteUserResponse } from "@nomodesk/shared";
import type { TestApp } from "../helpers/index.js";
import { cliEnv, runCli } from "../helpers/ac/cli.js";
import { signIn, WEB_ORIGIN } from "../helpers/ac/http.js";
import { createMatterWorld, INITIAL_PASSWORD, insertMatter, insertStep, NAMES, count, sql } from "../helpers/ac/office.js";
import { startSmtpSink, type SmtpSink } from "../helpers/ac/smtp-sink.js";
import {
  body, call, categoryIdByName, clientIdByShortName, insertEventRow, problemOf, seededWorld, TODAY,
} from "../helpers/ac/wave2.js";
import { authWorld, digestTables, insertTemplateRow, tokenOfMail } from "../helpers/ac/wave3-office.js";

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

const STEP = {
  title: "Κατάθεση μετά την επίδοση", howNote: null, anchorLabel: "Ημερομηνία επίδοσης", offsetValue: 3, offsetUnit: "days",
  ownerMode: "lead", isDeadline: false,
} as const;

describe("AC-ADMIN-2: categories", () => {
  it("AC-ADMIN-2: MT creates Ναυτικό, renames a category, is refused a second Ενοχικό with 409, and an archived Ποινικό οικονομικό leaves GET /categories while its matter still shows it", async () => {
    const w = await seededWorld();
    apps.push(w.app);

    const created = await call(w.app, "mt", "POST", "/categories", { name: "Ναυτικό", groupName: "Εμπορικό" });
    expect(created.statusCode).toBe(201);
    expect(body<Category>(created)).toMatchObject({ name: "Ναυτικό", groupName: "Εμπορικό", archived: false });

    const renamed = await call(w.app, "mt", "PATCH", `/categories/${await categoryIdByName("Εταιρικό")}`, { name: "Εταιρικό και χρηματιστηριακό" });
    expect(renamed.statusCode).toBe(200);
    expect(body<Category>(renamed).name).toBe("Εταιρικό και χρηματιστηριακό");

    const duplicate = await call(w.app, "mt", "POST", "/categories", { name: "Ενοχικό", groupName: "Αστικό" });
    expect(duplicate.statusCode).toBe(409);
    expect(problemOf(duplicate).code).toBe("category.duplicate-name");

    const penalId = await categoryIdByName("Ποινικό οικονομικό");
    const matterId = await insertMatter(w.practiceId, {
      clientId: await clientIdByShortName("ΒΟΡΤΥΠ"), categoryId: penalId, leadPersonId: w.mt.id, code: "Φ-2026/901", title: "Φάκελος σε ποινικό οικονομικό",
    });
    const archived = await call(w.app, "mt", "PATCH", `/categories/${penalId}`, { archived: true });
    expect(archived.statusCode).toBe(200);
    expect(body<Category>(archived).archived).toBe(true);

    const list = await call(w.app, "mt", "GET", "/categories");
    expect(list.statusCode).toBe(200);
    expect(body<{ categories: Category[] }>(list).categories.map((c) => c.name)).not.toContain("Ποινικό οικονομικό");
    const page = await call(w.app, "mt", "GET", `/matters/${matterId}`);
    expect(page.statusCode).toBe(200);
    expect(body<MatterPageResponse>(page).matter.categoryName).toBe("Ποινικό οικονομικό");
  });
});

describe("AC-ADMIN-4: template validation", () => {
  it("AC-ADMIN-4: replacing a template without a named date that a step still uses, and with 31 steps, are both refused with 400 and the template is unchanged", async () => {
    const w = await seededWorld();
    apps.push(w.app);
    const categoryId = await categoryIdByName("Ενοχικό");
    const templateId = await insertTemplateRow(w.practiceId, {
      categoryId, name: "Πρότυπο με ημερομηνία επίδοσης", anchors: ["Ημερομηνία επίδοσης"], steps: [{ title: STEP.title, anchorLabel: "Ημερομηνία επίδοσης" }],
    });
    const stored = async () => body<{ templates: Template[] }>(await call(w.app, "mt", "GET", "/templates")).templates.find((t) => t.id === templateId);
    const before = await stored();
    expect(before?.anchors.map((a) => a.label)).toEqual(["Ημερομηνία επίδοσης"]);

    const withoutAnchor = await call(w.app, "mt", "PUT", `/templates/${templateId}`, {
      categoryId, name: "Πρότυπο με ημερομηνία επίδοσης", anchors: [], steps: [STEP],
    });
    expect(withoutAnchor.statusCode).toBe(400);

    const tooMany = await call(w.app, "mt", "PUT", `/templates/${templateId}`, {
      categoryId, name: "Πρότυπο με ημερομηνία επίδοσης", anchors: [{ label: "Ημερομηνία επίδοσης" }], steps: Array.from({ length: 31 }, () => STEP),
    });
    expect(tooMany.statusCode).toBe(400);

    expect(await stored(), "the template is unchanged").toEqual(before);
  });
});

describe("AC-ADMIN-5: the review mark", () => {
  it("AC-ADMIN-5: marking an unreviewed template reviewed sets reviewedAt and reviewedBy, and saving a change to a step of a reviewed one sets both to null", async () => {
    const w = await seededWorld();
    apps.push(w.app);
    const categoryId = await categoryIdByName("Ενοχικό");

    const unreviewed = await insertTemplateRow(w.practiceId, { categoryId, name: "Πρότυπο προς έλεγχο", steps: [{ title: "Πρώτο βήμα" }] });
    const marked = await call(w.app, "mt", "POST", `/templates/${unreviewed}/review`);
    expect(marked.statusCode).toBe(200);
    const reviewed = body<Template>(marked);
    expect(typeof reviewed.reviewedAt).toBe("string");
    expect(reviewed.reviewedBy).toBe(w.mt.id);

    const already = await insertTemplateRow(w.practiceId, { categoryId, name: "Πρότυπο ελεγμένο", steps: [{ title: "Πρώτο βήμα" }], reviewedBy: w.mt.id });
    const edited = await call(w.app, "mt", "PUT", `/templates/${already}`, {
      categoryId, name: "Πρότυπο ελεγμένο", anchors: [],
      steps: [{ title: "Πρώτο βήμα, διορθωμένο", howNote: null, anchorLabel: null, offsetValue: 3, offsetUnit: "days", ownerMode: "lead", isDeadline: false }],
    });
    expect(edited.statusCode).toBe(200);
    const cleared = body<Template>(edited);
    expect(cleared.reviewedAt).toBeNull();
    expect(cleared.reviewedBy).toBeNull();
  });
});

const INVITE = {
  fullName: "Γιώργος Δήμου", email: "giorgos.dimou@office.example.test", roleTitle: "Δικηγόρος", defaultRateCents: 9000,
};
const NEW_PASSWORD = "twelve-chars";

const postJson = (app: TestApp, url: string, payload: unknown) =>
  app.inject({ method: "POST", url, headers: { origin: WEB_ORIGIN, "content-type": "application/json" }, payload: payload as object });

describe("AC-ADMIN-6: invitation with mail", () => {
  it("AC-ADMIN-6: MT's invitation creates a user who cannot sign in yet and sends one Greek mail whose link sets a 12-character password once, and a link older than 7 days is refused", async () => {
    const w = await authWorld({ config: { SMTP_URL: sink.url, MAIL_FROM: "Nomodesk <no-reply@nomodesk.example.test>" } });
    apps.push(w.app);
    sink.clear();

    const res = await w.api("mt", "POST", "/users", INVITE);
    expect(res.statusCode).toBe(201);
    const invited = body<InviteUserResponse>(res);
    expect(invited.inviteSent).toBe(true);
    expect(invited.user).toMatchObject({ fullName: INVITE.fullName, kind: "user", invitePending: true });
    const rows = await sql<{ kind: string; active: boolean }>(`select kind, active from people where email = $1`, [INVITE.email]);
    expect(rows).toEqual([{ kind: "user", active: true }]);
    expect((await signIn(w.app, INVITE.email, NEW_PASSWORD)).res.statusCode, "no sign-in before the password is set").toBeGreaterThanOrEqual(400);

    const mails = await sink.waitFor(1, 3000).catch(() => sink.mails);
    expect(mails, "exactly one mail was captured").toHaveLength(1);
    expect(mails[0]?.to).toEqual([INVITE.email]);
    expect(`${mails[0]?.subject}\n${mails[0]?.text ?? ""}`, "the mail is in Greek").toMatch(/[Α-Ωα-ωά-ώ]/);
    const token = tokenOfMail(mails[0]!);

    expect((await postJson(w.app, "/auth/reset-password", { token, newPassword: NEW_PASSWORD })).statusCode).toBe(200);
    expect((await signIn(w.app, INVITE.email, NEW_PASSWORD)).res.statusCode, "the 12-character password signs in").toBe(200);
    const again = await postJson(w.app, "/auth/reset-password", { token, newPassword: "another-twelve-chars" });
    expect(again.statusCode, "the same link a second time").toBeGreaterThanOrEqual(400);
    expect(again.statusCode).toBeLessThan(500);

    const second = await w.api("mt", "POST", "/users", { ...INVITE, fullName: "Άννα Δήμου", email: "anna.dimou@office.example.test" });
    expect(second.statusCode).toBe(201);
    const secondMail = (await sink.waitFor(2, 3000).catch(() => sink.mails))[1];
    expect(secondMail, "the second invitation was mailed").toBeDefined();
    const issuedAt = new Date(Date.now() - (7 * 24 * 60 + 60) * 60_000);
    await sql(`update auth_verification set created_at = $1, updated_at = $1, expires_at = $2`, [issuedAt, new Date(issuedAt.getTime() + 7 * 24 * 3_600_000)]);
    const stale = await postJson(w.app, "/auth/reset-password", { token: tokenOfMail(secondMail!), newPassword: NEW_PASSWORD });
    expect(stale.statusCode, "a link older than 7 days").toBeGreaterThanOrEqual(400);
    expect(stale.statusCode).toBeLessThan(500);
    expect((await signIn(w.app, "anna.dimou@office.example.test", NEW_PASSWORD)).res.statusCode).toBeGreaterThanOrEqual(400);
  });
});

describe("AC-ADMIN-13: invitation without mail", () => {
  it("AC-ADMIN-13: with mail disabled the invitation answers 201 with inviteSent false and no mail attempt, set-password lets him sign in, and resend-invite answers 409 mail.disabled", async () => {
    let attempts = 0;
    const mailer = { enabled: false as const, send: async () => void (attempts += 1) };
    const w = await authWorld({ mailer });
    apps.push(w.app);

    const res = await w.api("mt", "POST", "/users", INVITE);
    expect(res.statusCode).toBe(201);
    const invited = body<InviteUserResponse>(res);
    expect(invited.inviteSent).toBe(false);
    expect(await count("people", "email = $1 and kind = 'user'", [INVITE.email])).toBe(1);
    expect(attempts, "no mail was attempted").toBe(0);
    expect((await signIn(w.app, INVITE.email, NEW_PASSWORD)).res.statusCode, "no sign-in yet").toBeGreaterThanOrEqual(400);

    const resend = await w.api("mt", "POST", `/users/${invited.user.id}/resend-invite`);
    expect(resend.statusCode).toBe(409);
    expect(problemOf(resend).code).toBe("mail.disabled");
    expect(attempts, "resend attempted no mail either").toBe(0);

    const cli = await runCli("src/cli/set-password.ts", [INVITE.email], cliEnv(), `${NEW_PASSWORD}\n`);
    expect(cli.exitCode).toBe(0);
    expect((await signIn(w.app, INVITE.email, NEW_PASSWORD)).res.statusCode, "he signs in after set-password").toBe(200);
  });
});

describe("AC-ADMIN-8: deactivating a user", () => {
  it("AC-ADMIN-8: when MT sets TL inactive his session answers 401, he cannot sign in, GET /people no longer offers him, his name stays on his entries and his open steps stay on Σήμερα", async () => {
    const w = await authWorld();
    apps.push(w.app);
    const world = await createMatterWorld(w.office);
    await insertEventRow(w.office.practiceId, { matterId: world.matterId, authorId: w.office.tl.id, occurredOn: TODAY, note: "Σημείωση του Θοδωρή" });
    const stepId = await insertStep(w.office.practiceId, { matterId: world.matterId, ownerPersonId: w.office.tl.id, title: "Ανοιχτό βήμα του Θοδωρή", dueOn: TODAY });
    expect((await w.api("tl", "GET", "/me")).statusCode, "TL is signed in before").toBe(200);

    const res = await w.api("mt", "PATCH", `/users/${w.office.tl.id}`, { active: false });
    expect(res.statusCode).toBe(200);

    expect((await w.api("tl", "GET", "/me")).statusCode, "his session").toBe(401);
    const again = await signIn(w.app, w.office.tl.email, INITIAL_PASSWORD);
    expect(again.res.statusCode, "he cannot sign in").toBeGreaterThanOrEqual(400);
    expect(again.res.statusCode).toBeLessThan(500);

    const people = body<PeopleListResponse>(await w.api("mt", "GET", "/people"));
    expect(people.people.map((p) => p.id)).not.toContain(w.office.tl.id);
    const timeline = await w.api("mt", "GET", `/matters/${world.matterId}/events`);
    expect(timeline.statusCode).toBe(200);
    expect(body<TimelineResponse>(timeline).events.map((e) => e.authorName)).toEqual([NAMES.tl]);
    const today = body<TodayResponse>(await w.api("mt", "GET", "/today?scope=office"));
    expect([...today.overdue, ...today.today, ...today.upcoming].find((s) => s.id === stepId)?.ownerName).toBe(NAMES.tl);
  });
});

describe("AC-ADMIN-9: the last-admin guard", () => {
  it("AC-ADMIN-9: the only admin cannot clear her admin flag, deactivate herself or remove herself (409 people.last-admin, nothing changes); with a second admin she can clear the other's flag", async () => {
    const only = await authWorld();
    apps.push(only.app);
    const mtId = only.office.mt.id;
    const loginState = async () => ({
      tables: await digestTables(["people", "auth_user", "auth_account"]),
      sessions: await sql(`select id, user_id from auth_session order by id`),
    });
    const before = await loginState();
    const attempts = [
      ["clears her admin flag", () => only.api("mt", "PATCH", `/users/${mtId}`, { isAdmin: false })],
      ["deactivates herself", () => only.api("mt", "PATCH", `/users/${mtId}`, { active: false })],
      ["removes her own user", () => only.api("mt", "DELETE", `/users/${mtId}`)],
    ] as const;
    for (const [name, run] of attempts) {
      const res = await run();
      expect(res.statusCode, `she ${name}`).toBe(409);
      expect(problemOf(res).code, `she ${name}`).toBe("people.last-admin");
      expect(await loginState(), `nothing changed after she ${name}`).toEqual(before);
    }
    await only.app.close();
    apps.pop();

    const two = await authWorld();
    apps.push(two.app);
    await sql(`update people set is_admin = true where id = $1`, [two.office.np.id]);
    const cleared = await two.api("mt", "PATCH", `/users/${two.office.np.id}`, { isAdmin: false });
    expect(cleared.statusCode).toBe(200);
    expect(await sql(`select is_admin from people where id = $1`, [two.office.np.id])).toEqual([{ is_admin: false }]);
  });
});
