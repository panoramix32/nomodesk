// Wave 4 acceptance test of the canonical feed path (SPEC §4.10, §5.1, §7, ADR-35): the feed is served only on
// /ical/<token>/nomodesk.ics as the client sent it; every other spelling that the router would decode to the same route is
// answered like an unknown token (the same 404, no audit row, last_used_at untouched, nothing of the token in a log line,
// counted against the 30 unknown-token requests per hour of the IP). The limits run on the real clock and in the memory of
// the app, which each test builds anew.
import { afterEach, describe, expect, it } from "vitest";
import type { CalendarFeedCreated } from "@nomodesk/shared";
import { captureLogs, type TestApp } from "../helpers/index.js";
import { bodyWithoutRequestId } from "../helpers/ac/http.js";
import { sql } from "../helpers/ac/office.js";
import { body, call, seededWorld, type SeededWorld } from "../helpers/ac/wave2.js";
import { API_URL, tokenOfFeedUrl, WEB_URL } from "../helpers/ac/wave3-office.js";
import { percentEncodedFirst } from "../helpers/ac/wave4.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

const FIRST_IP = "203.0.113.9";
const SECOND_IP = "198.51.100.20";
const UNKNOWN_TOKEN = `${"Qk3-".repeat(11)}`;

const fetchPath = (w: SeededWorld, path: string, remoteAddress: string) =>
  call(w.app, null, "GET", path, undefined, { remoteAddress });

const lastUsed = async (): Promise<unknown> =>
  (await sql<{ last_used_at: unknown }>(`select last_used_at from calendar_feeds`))[0]?.last_used_at ?? null;

describe("AC-ICAL-8: only the canonical path is served", () => {
  it("AC-ICAL-8: from the first IP the spellings /%69cal/T, nomodesk%2Eics and a percent-encoded token answer the 404 of an unknown token with nothing written and no token in the logs, and /ical/T/nomodesk.ics answers 200 as text/calendar with one feed_read row", async () => {
    const logs = captureLogs();
    const w = await seededWorld({ config: { PUBLIC_API_URL: API_URL, PUBLIC_WEB_URL: WEB_URL }, logStream: logs.stream });
    app = w.app;
    const created = await call(w.app, "mt", "POST", "/me/calendar-feed");
    expect(created.statusCode, "the feed is created").toBe(201);
    const token = tokenOfFeedUrl(body<CalendarFeedCreated>(created).url);
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(await lastUsed(), "last_used_at is null before the first fetch").toBeNull();
    const audit = w.app.recordedAudit;

    const unknown = await fetchPath(w, `/ical/${UNKNOWN_TOKEN}/nomodesk.ics`, FIRST_IP);
    expect(unknown.statusCode, "an unknown token").toBe(404);
    const reference = { contentType: unknown.headers["content-type"], body: bodyWithoutRequestId(unknown) };
    const rowsBefore = audit?.entries.length ?? 0;

    const spellings = [
      ["/%69cal/T/nomodesk.ics", `/%69cal/${token}/nomodesk.ics`],
      ["/ical/T/nomodesk%2Eics", `/ical/${token}/nomodesk%2Eics`],
      ["/ical/ then T with its first character percent-encoded then /nomodesk.ics", `/ical/${percentEncodedFirst(token)}/nomodesk.ics`],
    ] as const;
    for (const [name, path] of spellings) {
      const res = await fetchPath(w, path, FIRST_IP);
      expect(res.statusCode, `${name} answers 404`).toBe(404);
      expect(res.headers["content-type"], `${name}: the content type of an unknown token`).toBe(reference.contentType);
      expect(bodyWithoutRequestId(res), `${name}: the body of an unknown token`).toEqual(reference.body);
      expect(audit?.entries.length, `${name} adds 0 audit rows`).toBe(rowsBefore);
      expect(await lastUsed(), `${name} leaves last_used_at null`).toBeNull();
    }

    const canonical = await fetchPath(w, `/ical/${token}/nomodesk.ics`, FIRST_IP);
    expect(canonical.statusCode, "the canonical path").toBe(200);
    expect(canonical.headers["content-type"]).toMatch(/^text\/calendar/);
    expect(audit?.entries.slice(rowsBefore).map((row) => row.action), "one feed_read row").toEqual(["feed_read"]);
    expect(await lastUsed(), "last_used_at is set").not.toBeNull();

    expect(logs.text(), "no captured log line holds the token or the part of it that follows its first character").not.toContain(token.slice(1));
    expect(logs.text()).not.toContain(token);
  });

  it("AC-ICAL-8: from the second IP 30 requests as /%69cal/T/nomodesk.ics answer 404, the request with an unknown token (the 31st miss) answers 429, and /ical/T/nomodesk.ics still answers 200", async () => {
    const w = await seededWorld({ config: { PUBLIC_API_URL: API_URL, PUBLIC_WEB_URL: WEB_URL } });
    app = w.app;
    const created = await call(w.app, "mt", "POST", "/me/calendar-feed");
    expect(created.statusCode).toBe(201);
    const token = tokenOfFeedUrl(body<CalendarFeedCreated>(created).url);

    const refused: number[] = [];
    for (let i = 0; i < 30; i += 1) refused.push((await fetchPath(w, `/%69cal/${token}/nomodesk.ics`, SECOND_IP)).statusCode);
    expect(refused.every((status) => status === 404), `the 30 refused spellings answer 404 (got ${[...new Set(refused)].join(", ")})`).toBe(true);

    const unknown = await fetchPath(w, `/ical/${UNKNOWN_TOKEN}/nomodesk.ics`, SECOND_IP);
    expect(unknown.statusCode, "the 31st miss of that IP").toBe(429);

    const canonical = await fetchPath(w, `/ical/${token}/nomodesk.ics`, SECOND_IP);
    expect(canonical.statusCode, "a valid feed from the same IP is still served").toBe(200);
  });
});
