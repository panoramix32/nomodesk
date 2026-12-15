// Wave 3 acceptance test of the calendar read (SPEC §5, §4.1): per day the open steps due and the entries of that day on
// the demo data, completed steps and archived matters left out, and a range of more than 62 days refused.
import { afterEach, describe, expect, it } from "vitest";
import type { CalendarResponse } from "@nomodesk/shared";
import type { TestApp } from "../helpers/index.js";
import { insertStep, matterByCode, sql } from "../helpers/ac/office.js";
import { body, call, problemOf, seededWorld } from "../helpers/ac/wave2.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

const ids = (rows: Array<{ id: string }>): string[] => rows.map((r) => r.id).sort();

describe("AC-CAL-6: the calendar range", () => {
  it("AC-CAL-6: December 2026 lists per day the open steps due and the entries of that day (16/12 holds 3 steps), without completed steps or archived matters, and 63 days are refused with 400", async () => {
    const w = await seededWorld();
    app = w.app;

    // Fixtures that must stay out: an open step of an archived matter and a completed step, both due on 16/12.
    const archived = await matterByCode("Φ-2025/112");
    const active = await matterByCode("Φ-2026/041");
    await insertStep(w.practiceId, { matterId: archived.id, ownerPersonId: w.mt.id, title: "Βήμα αρχειοθετημένου φακέλου", dueOn: "2026-12-16" });
    await insertStep(w.practiceId, { matterId: active.id, ownerPersonId: w.mt.id, title: "Ολοκληρωμένο βήμα", dueOn: "2026-12-16", status: "done" });

    const res = await call(w.app, "mt", "GET", "/calendar?from=2026-12-01&to=2026-12-31");
    expect(res.statusCode).toBe(200);
    const calendar = body<CalendarResponse>(res);
    expect(calendar.from).toBe("2026-12-01");
    expect(calendar.to).toBe("2026-12-31");
    expect(calendar.days.map((d) => d.date)).toEqual(Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`));

    const dueSteps = await sql<{ id: string; due_on: string }>(
      `select a.id, a.due_on::text as due_on from actions a join matters m on m.id = a.matter_id
        where a.status = 'open' and m.status = 'active' and a.due_on between '2026-12-01' and '2026-12-31'`,
    );
    const entries = await sql<{ id: string; occurred_on: string }>(
      `select e.id, e.occurred_on::text as occurred_on from events e join matters m on m.id = e.matter_id
        where m.status = 'active' and e.occurred_on between '2026-12-01' and '2026-12-31'`,
    );
    expect(dueSteps.length, "the seed has open steps due in December").toBeGreaterThan(20);
    for (const day of calendar.days) {
      expect(ids(day.steps), `steps of ${day.date}`).toEqual(ids(dueSteps.filter((s) => s.due_on === day.date)));
      expect(ids(day.events), `entries of ${day.date}`).toEqual(ids(entries.filter((e) => e.occurred_on === day.date)));
    }
    expect(calendar.days.find((d) => d.date === "2026-12-16")?.steps).toHaveLength(3);

    const tooLong = await call(w.app, "mt", "GET", "/calendar?from=2026-12-01&to=2027-02-01");
    expect(tooLong.statusCode).toBe(400);
    expect(problemOf(tooLong).code).toBe("validation.failed");
  });
});
