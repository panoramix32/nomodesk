// Wave 3 acceptance tests of the per-user iCal feed (SPEC §4.10, §5, §5.1, §7): a secret URL created once, its hash stored,
// the public .ics body with the owner's dated open steps and the office's open deadline steps and nothing else, the
// 404 of every dead or malformed token, the audit rows without the token, and the two fetch limits. The business clock is
// pinned to 14/12/2026; the feed window is 30 days back to 365 days ahead of that date.
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { CalendarFeedCreated, CalendarFeedStatus } from "@nomodesk/shared";
import { captureLogs, type TestApp } from "../helpers/index.js";
import { bodyWithoutRequestId } from "../helpers/ac/http.js";
import { insertStep, matterByCode, sql } from "../helpers/ac/office.js";
import { body, call, seededWorld, type SeededWorld } from "../helpers/ac/wave2.js";
import {
  API_URL, overlongIcsLines, parseIcsEvents, pathOfUrl, sentencesOf, tokenOfFeedUrl, unfoldIcs, WEB_URL,
} from "../helpers/ac/wave3-office.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

const CONFIG = { PUBLIC_API_URL: API_URL, PUBLIC_WEB_URL: WEB_URL };

async function world(options: { logStream?: NodeJS.WritableStream } = {}): Promise<SeededWorld> {
  const w = await seededWorld({ config: CONFIG, ...(options.logStream ? { logStream: options.logStream as never } : {}) });
  app = w.app;
  return w;
}

interface Feed {
  url: string;
  path: string;
  token: string;
}

async function createFeed(w: SeededWorld): Promise<Feed> {
  const res = await call(w.app, "mt", "POST", "/me/calendar-feed");
  expect(res.statusCode, "the feed is created").toBe(201);
  const { url } = body<CalendarFeedCreated>(res);
  return { url, path: pathOfUrl(url), token: tokenOfFeedUrl(url) };
}

const fetchFeed = (w: SeededWorld, path: string, remoteAddress?: string) =>
  call(w.app, null, "GET", path, undefined, remoteAddress ? { remoteAddress } : {});

describe("AC-ICAL-1: creating a feed", () => {
  it("AC-ICAL-1: POST /me/calendar-feed answers 201 with PUBLIC_API_URL/ical/<token>/nomodesk.ics, stores only the SHA-256 of the token, and GET /me/calendar-feed reports active without the token or the URL", async () => {
    const w = await world();
    const before = await call(w.app, "mt", "GET", "/me/calendar-feed");
    expect(before.statusCode).toBe(200);
    expect(body<CalendarFeedStatus>(before)).toMatchObject({ active: false, createdAt: null });

    const res = await call(w.app, "mt", "POST", "/me/calendar-feed");
    expect(res.statusCode).toBe(201);
    const created = body<CalendarFeedCreated>(res);
    const match = new RegExp(`^${API_URL.replace(/[.]/g, "\\.")}/ical/([A-Za-z0-9_-]{43,})/nomodesk\\.ics$`).exec(created.url);
    expect(match, `the URL has the form PUBLIC_API_URL/ical/<token>/nomodesk.ics, got ${created.url}`).not.toBeNull();
    const token = match?.[1] as string;

    const rows = await sql<Record<string, unknown>>(`select * from calendar_feeds where person_id = $1`, [w.mt.id]);
    expect(rows, "one feed row for MT").toHaveLength(1);
    expect(rows[0]?.token_hash).toBe(createHash("sha256").update(token, "utf8").digest("hex"));
    expect(JSON.stringify(rows), "the token itself is not stored").not.toContain(token);

    const status = await call(w.app, "mt", "GET", "/me/calendar-feed");
    expect(status.statusCode).toBe(200);
    const parsed = body<CalendarFeedStatus>(status);
    expect(parsed.active).toBe(true);
    expect(parsed.createdAt).toBe(created.createdAt);
    expect(status.body, "the status never returns the token or the URL").not.toContain(token);
    expect(Object.keys(parsed)).not.toContain("url");
  });
});

describe("AC-ICAL-2: the feed body", () => {
  it("AC-ICAL-2: the URL answers 200 as text/calendar with 11 all-day events (7 open dated steps of MT and 4 open deadline steps), a Προθεσμία summary for Φ-2026/049 on 16/12, stable UIDs, lines of at most 75 octets and no timeline note, Πώς note or client-card field", async () => {
    const w = await world();
    const feed = await createFeed(w);

    const res = await fetchFeed(w, feed.path);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("text/calendar; charset=utf-8");
    const text = res.body;
    expect(text).not.toContain("\uFFFD");
    expect(text.startsWith("BEGIN:VCALENDAR")).toBe(true);
    expect(text.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
    expect(unfoldIcs(text)).toMatch(/^VERSION:2\.0$/m);

    const events = parseIcsEvents(text);
    expect(events).toHaveLength(11);
    for (const event of events) {
      expect(event.params("DTSTART"), "an all-day event").toBe("VALUE=DATE");
      expect(event.get("DTSTART")).toMatch(/^\d{8}$/);
      expect(event.get("UID")).toMatch(/^[0-9a-f-]{36}@nomodesk$/);
    }
    const deadline = events.find((e) => e.get("DTSTART") === "20261216" && (e.get("SUMMARY") ?? "").includes("Φ-2026/049"));
    expect(deadline, "the deadline step of Φ-2026/049 due 16/12").toBeDefined();
    expect(deadline?.get("SUMMARY")?.startsWith("Προθεσμία · ")).toBe(true);
    expect(overlongIcsLines(text), "no line exceeds 75 octets").toEqual([]);

    const again = await fetchFeed(w, feed.path);
    expect(again.statusCode).toBe(200);
    expect(parseIcsEvents(again.body).map((e) => e.get("UID")).sort()).toEqual(events.map((e) => e.get("UID")).sort());

    const plain = unfoldIcs(text).replace(/\\([,;\\])/g, "$1");
    const notes = await sql<{ text: string }>(
      `select note as text from events union all select how_note from actions where how_note is not null`,
    );
    for (const row of notes) {
      for (const sentence of sentencesOf(row.text)) expect(plain, `no note sentence: ${sentence}`).not.toContain(sentence);
    }
    const clients = await sql<Record<string, string | null>>(`select name, short_name, contact_name, phone, email, tax_id from clients`);
    expect(clients).toHaveLength(11);
    for (const client of clients) {
      for (const value of Object.values(client)) {
        if (value) expect(plain, `no client-card field: ${value}`).not.toContain(value);
      }
    }
  });
});

describe("AC-ICAL-3: dead and malformed tokens", () => {
  it("AC-ICAL-3: a revoked, replaced or deactivated owner's URL, an unknown token and malformed tokens (x, 500 characters, %2F) all answer 404 with the same body, and the new URL answers 200", async () => {
    const w = await world();

    const first = await createFeed(w);
    expect((await fetchFeed(w, first.path)).statusCode, "the URL works while the feed is active").toBe(200);
    expect((await call(w.app, "mt", "DELETE", "/me/calendar-feed")).statusCode).toBe(204);
    const revoked = await fetchFeed(w, first.path);
    expect(revoked.statusCode, "revoked").toBe(404);
    const reference = bodyWithoutRequestId(revoked);

    const old = await createFeed(w);
    const replacement = await createFeed(w);
    expect(replacement.path).not.toBe(old.path);
    expect((await fetchFeed(w, old.path)).statusCode, "replaced").toBe(404);
    expect((await fetchFeed(w, replacement.path)).statusCode, "the new URL").toBe(200);

    const dead = [
      ["a well-formed unknown token", `/ical/${"Qk3-".repeat(11)}/nomodesk.ics`],
      ["x", "/ical/x/nomodesk.ics"],
      ["500 characters", `/ical/${"a".repeat(500)}/nomodesk.ics`],
      ["%2F", "/ical/ab%2Fcd/nomodesk.ics"],
    ] as const;
    for (const [name, path] of dead) {
      const res = await fetchFeed(w, path);
      expect(res.statusCode, `${name} answers 404, never 400`).toBe(404);
      expect(bodyWithoutRequestId(res), `${name}: the same body as a revoked URL`).toEqual(reference);
    }

    await sql(`update people set active = false where id = $1`, [w.mt.id]);
    expect((await fetchFeed(w, replacement.path)).statusCode, "owner set inactive").toBe(404);
  });
});

describe("AC-ICAL-4: audit and logs", () => {
  it("AC-ICAL-4: creating, fetching, regenerating and revoking add one row each (feed_create, feed_read, feed_create, feed_revoke) for MT on calendar_feed, with the caller's IP on the fetch, and neither audit nor logs hold the token", async () => {
    const logs = captureLogs();
    const w = await world({ logStream: logs.stream });
    const audit = w.app.recordedAudit!;
    const tokens: string[] = [];
    const step = async (name: string, run: () => Promise<unknown>) => {
      audit.clear();
      await run();
      expect(audit.entries, `${name}: exactly one audit row`).toHaveLength(1);
      return audit.entries[0];
    };

    let feed!: Feed;
    const created = await step("create", async () => {
      feed = await createFeed(w);
      tokens.push(feed.token);
    });
    const fetched = await step("fetch", async () => {
      const res = await fetchFeed(w, feed.path, "203.0.113.9");
      expect(res.statusCode).toBe(200);
    });
    const regenerated = await step("regenerate", async () => {
      feed = await createFeed(w);
      tokens.push(feed.token);
    });
    const revoked = await step("revoke", async () => {
      expect((await call(w.app, "mt", "DELETE", "/me/calendar-feed")).statusCode).toBe(204);
    });

    expect([created?.action, fetched?.action, regenerated?.action, revoked?.action]).toEqual(["feed_create", "feed_read", "feed_create", "feed_revoke"]);
    for (const row of [created, fetched, regenerated, revoked]) {
      expect(row).toMatchObject({ practiceId: w.practiceId, actorPersonId: w.mt.id, entityType: "calendar_feed" });
    }
    expect(fetched?.ip).toBe("203.0.113.9");

    const everything = `${JSON.stringify(audit.entries)}${logs.text()}`;
    for (const token of tokens) {
      expect(token.length).toBeGreaterThanOrEqual(43);
      expect(everything, "no token in audit rows or log lines").not.toContain(token);
    }
  });
});

describe("AC-ICAL-5: fetch limits", () => {
  it("AC-ICAL-5: the 61st fetch of one token within the hour answers 429 after 60 answers of 200, and the 31st request with an unknown token from a second IP answers 429", async () => {
    const w = await world();
    const feed = await createFeed(w);

    const fetched: number[] = [];
    for (let i = 0; i < 61; i += 1) fetched.push((await fetchFeed(w, feed.path, "203.0.113.9")).statusCode);
    expect(fetched.slice(0, 60).every((s) => s === 200), "the first 60 fetches answer 200").toBe(true);
    expect(fetched[60]).toBe(429);

    const unknown: number[] = [];
    for (let i = 0; i < 31; i += 1) {
      unknown.push((await fetchFeed(w, `/ical/${String(i).padStart(2, "0")}${"Zq7-".repeat(10)}/nomodesk.ics`, "198.51.100.20")).statusCode);
    }
    expect(unknown.slice(0, 30).every((s) => s === 404), "the first 30 unknown tokens answer 404").toBe(true);
    expect(unknown[30]).toBe(429);
  });
});

describe("AC-ICAL-6: what the feed leaves out", () => {
  it("AC-ICAL-6: a completed step, an undated step, a step on an archived matter, an ordinary step of NP and a step due in 400 days of MT do not appear and the count stays 11", async () => {
    const w = await world();
    const active = await matterByCode("Φ-2026/041");
    const archived = await matterByCode("Φ-2025/112");
    const left = {
      done: await insertStep(w.practiceId, { matterId: active.id, ownerPersonId: w.mt.id, title: "Ολοκληρωμένο βήμα της Μαρίας", dueOn: "2026-12-20", status: "done" }),
      undated: await insertStep(w.practiceId, { matterId: active.id, ownerPersonId: w.mt.id, title: "Βήμα της Μαρίας χωρίς ημερομηνία", dueOn: null }),
      archived: await insertStep(w.practiceId, { matterId: archived.id, ownerPersonId: w.mt.id, title: "Βήμα της Μαρίας σε αρχειοθετημένο φάκελο", dueOn: "2026-12-20" }),
      ordinaryOfNp: await insertStep(w.practiceId, { matterId: active.id, ownerPersonId: w.np.id, title: "Συνηθισμένο βήμα του Νίκου", dueOn: "2026-12-20" }),
      farAway: await insertStep(w.practiceId, { matterId: active.id, ownerPersonId: w.mt.id, title: "Βήμα της Μαρίας σε 400 ημέρες", dueOn: "2028-01-18" }),
    };
    const feed = await createFeed(w);

    const res = await fetchFeed(w, feed.path);
    expect(res.statusCode).toBe(200);
    const events = parseIcsEvents(res.body);
    expect(events).toHaveLength(11);
    const uids = events.map((e) => e.get("UID"));
    for (const [name, id] of Object.entries(left)) expect(uids, `${name} is not in the feed`).not.toContain(`${id}@nomodesk`);
  });
});
