// CR-001 pins (green before and after): the API configured as behind a prefix-stripping proxy, PUBLIC_API_URL ending in
// /api and every request arriving without that prefix. Production mode, real sessions, a local SMTP sink.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { CalendarFeedCreated } from "@nomodesk/shared";
import { createTestApp, truncateAll, type TestApp } from "../helpers/index.js";
import { sessionCookie, setCookies, signIn, type Signed } from "../helpers/ac/http.js";
import { createOffice, INITIAL_PASSWORD, type Office } from "../helpers/ac/office.js";
import { startSmtpSink, type CapturedMail, type SmtpSink } from "../helpers/ac/smtp-sink.js";
import { pathOfUrl } from "../helpers/ac/wave3-office.js";

const ORIGIN = "https://h.example";
const PUBLIC_API = `${ORIGIN}/api`;
const NEW_PASSWORD = "brand-new-password-test-1";

let sink: SmtpSink;
let office: Office;
let app: TestApp;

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
  app = await createTestApp({
    config: {
      NODE_ENV: "production",
      AUTH_SECRET: "kf8q-fake-test-secret-for-boot-checks-0123456789",
      PUBLIC_WEB_URL: ORIGIN,
      PUBLIC_API_URL: PUBLIC_API,
      CORS_ORIGINS: [ORIGIN],
      SMTP_URL: sink.url,
      MAIL_FROM: "Nomodesk <no-reply@nomodesk.example.test>",
      FIXED_NOW: undefined,
    },
  });
});
afterEach(async () => {
  await app.close();
});

const signInAs = (email: string, password: string): Promise<Signed> => signIn(app, email, password, { origin: ORIGIN });

const get = (url: string, cookie?: string) => app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });

const post = (url: string, payload: unknown, cookie?: string) =>
  app.inject({
    method: "POST",
    url,
    headers: { origin: ORIGIN, "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    payload: payload as object,
  });

/** The one mailed link to the web reset page; it must be on the web origin, never under the API path. */
function resetLinkOf(mail: CapturedMail): URL {
  expect(mail.urls.filter((u) => u.startsWith(PUBLIC_API)), "links under the API URL").toEqual([]);
  const link = mail.urls.find((u) => u.startsWith(`${ORIGIN}/reset-password`));
  expect(link, `a link to ${ORIGIN}/reset-password among ${mail.urls.join(", ")}`).toBeDefined();
  return new URL(link as string);
}

const tokenOf = (link: URL): string =>
  link.searchParams.get("token") ?? decodeURIComponent(link.pathname.split("/").filter(Boolean).pop() ?? "");

describe("pin: the API under a public URL with /api, behind a proxy that strips it", () => {
  it("pin: sign-in sets the session cookie for the whole host, GET /me answers 200 and sign-out ends the session", async () => {
    const signed = await signInAs(office.mt.email, INITIAL_PASSWORD);
    expect(signed.res.statusCode).toBe(200);
    const cookie = sessionCookie(signed.res);
    expect(cookie, "a session cookie is set").not.toBeNull();
    for (const set of setCookies(signed.res)) {
      expect(set.attributes.path, `Path of ${set.name}`).toBe("/");
      expect(set.attributes.domain, `Domain of ${set.name}`).toBeUndefined();
    }

    const me = await get("/me", signed.header);
    expect(me.statusCode).toBe(200);
    expect((me.json() as { person: { id: string } }).person.id).toBe(office.mt.id);

    expect((await post("/auth/sign-out", {}, signed.header)).statusCode).toBe(200);
    expect((await get("/me", signed.header)).statusCode).toBe(401);
  });

  it("pin: a requested password reset mails a link on the web origin whose token sets a new password", async () => {
    expect((await post("/auth/request-password-reset", { email: office.np.email })).statusCode).toBe(200);
    const [mail] = await sink.waitFor(1);
    const link = resetLinkOf(mail as CapturedMail);

    const set = await post("/auth/reset-password", { token: tokenOf(link), newPassword: NEW_PASSWORD });
    expect(set.statusCode).toBe(200);
    expect((await signInAs(office.np.email, NEW_PASSWORD)).res.statusCode).toBe(200);
  });

  it("pin: an invitation mails a link on the web origin through which the invited person can sign in", async () => {
    const admin = await signInAs(office.mt.email, INITIAL_PASSWORD);
    const email = "nk@office.example.test";
    const invited = await post(
      "/users",
      { fullName: "Νίκος Κωστόπουλος", email, roleTitle: "Δικηγόρος", defaultRateCents: 9000 },
      admin.header,
    );
    expect(invited.statusCode).toBe(201);
    const [mail] = await sink.waitFor(1);
    const link = resetLinkOf(mail as CapturedMail);

    expect((await post("/auth/reset-password", { token: tokenOf(link), newPassword: NEW_PASSWORD })).statusCode).toBe(200);
    expect((await signInAs(email, NEW_PASSWORD)).res.statusCode).toBe(200);
  });

  it("pin: the calendar feed URL carries the /api path and answers 200 when requested without it", async () => {
    const signed = await signInAs(office.mt.email, INITIAL_PASSWORD);
    const created = await post("/me/calendar-feed", {}, signed.header);
    expect(created.statusCode).toBe(201);
    const { url } = created.json() as CalendarFeedCreated;
    expect(url.startsWith(`${PUBLIC_API}/ical/`), `feed URL ${url.replace(/ical\/[^/]+/, "ical/<token>")}`).toBe(true);

    const feed = await get(pathOfUrl(url).slice("/api".length));
    expect(feed.statusCode).toBe(200);
    expect(feed.body.startsWith("BEGIN:VCALENDAR")).toBe(true);
  });
});
