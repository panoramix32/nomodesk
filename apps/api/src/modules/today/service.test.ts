import { TodayResponse } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { buildToday, compareTodayRows, todayStepCount, type LoggedEventRow, type TodayStepRow } from "./service.js";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function step(n: number, dueOn: string | null, overrides: Partial<TodayStepRow> = {}): TodayStepRow {
  return {
    id: uuid(n), matterId: uuid(900), chainId: null, position: null, title: `Βήμα ${n}`, howNote: null,
    ownerPersonId: uuid(700), dueOn, isDeadline: false, dueSource: "manual", anchorLabel: null, offsetValue: null,
    offsetUnit: null, status: "open", doneAt: null, doneBy: null, createdAt: new Date("2026-12-01T08:00:00Z"),
    updatedAt: new Date("2026-12-01T08:00:00Z"), matterCode: "Φ-2026/001", matterTitle: "Φάκελος", clientId: uuid(800),
    clientName: "Πελάτης ΑΕ", clientShortName: "ΠΕΛ", ownerName: "Α Β", ownerInitials: "ΑΒ", loggedTodayMinutes: 0,
    chainLength: null, ...overrides,
  };
}

const NONE = { mine: 0, office: 0 };

describe("buildToday windows", () => {
  const today = "2026-12-14";
  const steps = [
    step(1, "2026-12-13"), step(2, "2026-12-14"), step(3, "2026-12-18"), step(4, "2026-12-19"),
    step(5, "2026-12-14", { status: "done" }), step(6, null), step(7, "2026-01-01"),
  ];
  const response = buildToday({ today, scope: "office", steps, logged: [], minutes: NONE });

  it("puts overdue (oldest first), today and the next four days in their windows and drops the rest", () => {
    expect(response.overdue.map((s) => s.id)).toEqual([uuid(7), uuid(1)]);
    expect(response.today.map((s) => s.id)).toEqual([uuid(2)]);
    expect(response.upcoming.map((s) => s.id)).toEqual([uuid(3)]);
    expect(todayStepCount(response)).toBe(4);
  });

  it("carries the chain position and length of a chain step and nulls for a standalone one", () => {
    const chained = buildToday({
      today, scope: "office", logged: [], minutes: NONE,
      steps: [step(8, today, { chainId: uuid(950), position: 3, chainLength: 4 }), step(9, today)],
    });
    expect(chained.today.map((s) => [s.position, s.chainLength])).toEqual([[3, 4], [null, null]]);
    expect(TodayResponse.parse(chained)).toEqual(chained);
  });

  it("carries the business date it was computed for and parses against the contract", () => {
    expect(response.date).toBe(today);
    expect(TodayResponse.parse(response)).toEqual(response);
  });

  it("reaches over a month and year end: today + 4 on 29 December is 2 January", () => {
    const r = buildToday({
      today: "2026-12-29", scope: "office", minutes: NONE, logged: [],
      steps: [step(1, "2027-01-02"), step(2, "2027-01-03")],
    });
    expect(r.upcoming.map((s) => s.id)).toEqual([uuid(1)]);
  });
});

describe("compareTodayRows", () => {
  it("orders by due date, then matter code, then id", () => {
    const rows = [
      step(3, "2026-12-15", { matterCode: "Φ-2026/002" }),
      step(2, "2026-12-15", { matterCode: "Φ-2026/001" }),
      step(1, "2026-12-16", { matterCode: "Φ-2026/001" }),
      step(4, "2026-12-15", { matterCode: "Φ-2026/001" }),
    ];
    expect(rows.sort(compareTodayRows).map((r) => r.id)).toEqual([uuid(2), uuid(4), uuid(3), uuid(1)]);
  });
});

describe("logged today panel", () => {
  it("shapes the entries and carries both totals as given", () => {
    const logged: LoggedEventRow = {
      id: uuid(50), matterId: uuid(900), matterCode: "Φ-2026/001", clientId: uuid(800), occurredOn: "2026-12-14",
      startTime: null, endTime: null, minutes: 15, kind: "note", note: null, billable: true, source: "quick",
      authorPersonId: uuid(700), authorName: "Α Β", authorInitials: "ΑΒ", createdAt: new Date("2026-12-14T07:00:00Z"),
      clientName: "Πελάτης ΑΕ", clientShortName: null,
    };
    const r = buildToday({ today: "2026-12-14", scope: "me", steps: [], logged: [logged], minutes: { mine: 15, office: 45 } });
    expect(r.scope).toBe("me");
    expect(r.logged.events[0]).toMatchObject({ id: uuid(50), note: "", clientName: "Πελάτης ΑΕ", minutes: 15 });
    expect(r.logged).toMatchObject({ myMinutes: 15, officeMinutes: 45 });
  });
});
