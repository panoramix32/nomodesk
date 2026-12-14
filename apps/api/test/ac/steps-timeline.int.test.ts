// Wave 1 acceptance tests of Σήμερα, one-click time and the matter timeline (SPEC §4.1, §4.2, §5). The data is
// written with SQL (a small office, one client, a few matters); callers are fake sessions of MT. The business clock is
// FIXED_NOW (Monday 14/12/2026).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asPerson, createTestApp, truncateAll, type TestApp } from "../helpers/index.js";
import {
  count,
  createMatterWorld,
  createOffice,
  insertCategory,
  insertMatter,
  insertStep,
  sql,
  type Office,
} from "../helpers/ac/office.js";

let app: TestApp | null = null;
let office: Office;
beforeEach(async () => {
  await truncateAll();
  office = await createOffice({ logins: false });
});
afterEach(async () => {
  await app?.close();
  app = null;
});

const post = (a: TestApp, url: string, payload?: unknown) =>
  a.inject({ method: "POST", url, ...(payload === undefined ? {} : { payload: payload as object }) });

describe("AC-TODAY-2: what Σήμερα holds", () => {
  it("AC-TODAY-2: overdue, today and upcoming hold the open dated steps of active matters in their windows and nothing else", async () => {
    const { matterId, clientId } = await createMatterWorld(office);
    const categoryId = await insertCategory(office.practiceId, "Εμπορικό");
    const archivedId = await insertMatter(office.practiceId, {
      clientId, categoryId, leadPersonId: office.mt.id, code: "Φ-2025/002", title: "Αρχειοθετημένος φάκελος",
      status: "archived", closedOn: "2026-06-30",
    });
    const step = (title: string, dueOn: string | null, extra: { status?: "open" | "done"; matter?: string } = {}) =>
      insertStep(office.practiceId, {
        matterId: extra.matter ?? matterId, ownerPersonId: office.mt.id, title, dueOn, status: extra.status,
      });
    const yesterday = await step("Βήμα χθες", "2026-12-13");
    const today = await step("Βήμα σήμερα", "2026-12-14");
    const inFour = await step("Βήμα σε 4 ημέρες", "2026-12-18");
    const inFive = await step("Βήμα σε 5 ημέρες", "2026-12-19");
    const done = await step("Ολοκληρωμένο βήμα", "2026-12-14", { status: "done" });
    const undated = await step("Βήμα χωρίς ημερομηνία", null);
    const archived = await step("Βήμα σε αρχειοθετημένο φάκελο", "2026-12-14", { matter: archivedId });

    app = await createTestApp({ sessionResolver: asPerson(office.mt) });
    const res = await app.inject({ method: "GET", url: "/today" });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      overdue: Array<{ id: string }>; today: Array<{ id: string }>; upcoming: Array<{ id: string }>;
    };
    expect(body.overdue.map((s) => s.id)).toEqual([yesterday]);
    expect(body.today.map((s) => s.id)).toEqual([today]);
    expect(body.upcoming.map((s) => s.id)).toEqual([inFour]);
    for (const absent of [inFive, done, undated, archived]) expect(res.body).not.toContain(absent);
  });
});

describe("AC-TIME-2: one quick event per step, author and day", () => {
  it("AC-TIME-2: +15′ then +30′ on one step the same day leave one billable quick event of 45 minutes at her rate with the step title as note", async () => {
    const { matterId } = await createMatterWorld(office);
    const title = "Σύνταξη εγγράφου δοκιμής";
    const stepId = await insertStep(office.practiceId, { matterId, ownerPersonId: office.mt.id, title, dueOn: "2026-12-14" });
    app = await createTestApp({ sessionResolver: asPerson(office.mt) });

    const first = await post(app, `/actions/${stepId}/quick-time`, { minutes: 15 });
    expect(first.statusCode).toBe(200);
    const second = await post(app, `/actions/${stepId}/quick-time`, { minutes: 30 });
    expect(second.statusCode).toBe(200);
    expect((second.json() as { minutes: number }).minutes).toBe(45);

    const events = await sql<{
      minutes: number; billable: boolean; rate_cents: number; note: string; author_person_id: string; on: string; source: string;
    }>(`select minutes, billable, rate_cents, note, author_person_id, occurred_on::text as on, source from events where matter_id = $1`, [matterId]);
    expect(events).toEqual([
      { minutes: 45, billable: true, rate_cents: 15000, note: title, author_person_id: office.mt.id, on: "2026-12-14", source: "quick" },
    ]);
  });
});

describe("AC-TIME-3: quick time accepts 15 or 30", () => {
  it("AC-TIME-3: 20 minutes is refused with 400 and no event is created", async () => {
    const { matterId } = await createMatterWorld(office);
    const stepId = await insertStep(office.practiceId, { matterId, ownerPersonId: office.mt.id, title: "Ανοιχτό βήμα", dueOn: "2026-12-14" });
    app = await createTestApp({ sessionResolver: asPerson(office.mt) });

    const res = await post(app, `/actions/${stepId}/quick-time`, { minutes: 20 });
    expect(res.statusCode).toBe(400);
    expect(await count("events")).toBe(0);
  });
});

describe("AC-MATTER-2: timeline paging", () => {
  it("AC-MATTER-2: 50 events by default, 100 at most, 101 refused, and following the cursors returns all 120 exactly once newest first", async () => {
    const { matterId } = await createMatterWorld(office);
    const inserted = await sql<{ id: string; day: string; start: string }>(
      `insert into events (practice_id, matter_id, occurred_on, start_time, end_time, minutes, kind, note, author_person_id, billable, rate_cents, source, created_by)
       select $1, $2, date '2026-01-01' + (n / 3), time '09:00' + (n % 3) * interval '1 hour',
              time '09:30' + (n % 3) * interval '1 hour', 30, 'note', 'Εγγραφή ' || n, $3, true, 15000, 'composer', $3
         from generate_series(0, 119) as n
       returning id, occurred_on::text as day, start_time::text as start`,
      [office.practiceId, matterId, office.mt.id],
    );
    expect(inserted).toHaveLength(120);
    const newestFirst = [...inserted]
      .sort((a, b) => (a.day === b.day ? (a.start < b.start ? 1 : -1) : a.day < b.day ? 1 : -1))
      .map((e) => e.id);

    app = await createTestApp({ sessionResolver: asPerson(office.mt) });
    type Page = { events: Array<{ id: string }>; nextCursor: string | null };
    const get = (query: string) => app!.inject({ method: "GET", url: `/matters/${matterId}/events${query}` });

    const byDefault = await get("");
    expect(byDefault.statusCode).toBe(200);
    const firstPage = byDefault.json() as Page;
    expect(firstPage.events.map((e) => e.id)).toEqual(newestFirst.slice(0, 50));
    expect(firstPage.nextCursor).not.toBeNull();

    const hundred = await get("?limit=100");
    expect(hundred.statusCode).toBe(200);
    expect((hundred.json() as Page).events).toHaveLength(100);
    expect((await get("?limit=101")).statusCode).toBe(400);

    const seen: string[] = [];
    let page: Page = firstPage;
    for (let guard = 0; guard < 10; guard += 1) {
      seen.push(...page.events.map((e) => e.id));
      if (page.nextCursor === null) break;
      const next = await get(`?cursor=${encodeURIComponent(page.nextCursor)}`);
      expect(next.statusCode).toBe(200);
      page = next.json() as Page;
    }
    expect(seen).toEqual(newestFirst);
  });
});
