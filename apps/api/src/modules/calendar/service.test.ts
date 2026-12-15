import { CalendarQuery, CalendarResponse } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import type { LoggedEventRow, TodayStepRow } from "../today/service.js";
import { buildCalendar, calendarCounts, compareCalendarEvents, daysOf } from "./service.js";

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

function entry(n: number, occurredOn: string, overrides: Partial<LoggedEventRow> = {}): LoggedEventRow {
  return {
    id: uuid(n), matterId: uuid(900), matterCode: "Φ-2026/001", clientId: uuid(800), clientName: "Πελάτης ΑΕ",
    clientShortName: "ΠΕΛ", occurredOn, startTime: null, endTime: null, minutes: 0, kind: "note", note: "κείμενο",
    billable: true, source: "composer", authorPersonId: uuid(700), authorName: "Α Β", authorInitials: "ΑΒ",
    createdAt: new Date("2026-12-01T08:00:00Z"), ...overrides,
  };
}

describe("calendar days", () => {
  it("lists every day of the range in order, across a month and a year boundary", () => {
    expect(daysOf("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(daysOf("2026-12-01", "2026-12-01")).toEqual(["2026-12-01"]);
    expect(daysOf("2026-12-02", "2026-12-01")).toEqual([]);
  });

  it("accepts 62 days and refuses 63 days or an end before the start in the contract query", () => {
    expect(CalendarQuery.safeParse({ from: "2026-12-01", to: "2027-01-31" }).success).toBe(true);
    expect(CalendarQuery.safeParse({ from: "2026-12-01", to: "2027-02-01" }).success).toBe(false);
    expect(CalendarQuery.safeParse({ from: "2026-12-02", to: "2026-12-01" }).success).toBe(false);
  });
});

describe("buildCalendar", () => {
  const response = buildCalendar({
    from: "2026-12-01",
    to: "2026-12-03",
    steps: [
      step(1, "2026-12-02", { matterCode: "Φ-2026/009" }),
      step(2, "2026-12-02", { matterCode: "Φ-2026/001" }),
      step(3, "2026-12-02", { status: "done" }),
      step(4, null),
      step(5, "2026-12-09"),
      step(6, "2026-12-01"),
    ],
    events: [
      entry(11, "2026-12-03", { startTime: null, createdAt: new Date("2026-12-03T07:00:00Z") }),
      entry(12, "2026-12-03", { startTime: "11:00", endTime: "12:00", minutes: 60 }),
      entry(13, "2026-12-03", { startTime: "09:30", endTime: "10:00", minutes: 30 }),
      entry(14, "2026-11-30"),
    ],
  });

  it("puts each open step on its due day by matter code and leaves out done, undated and out-of-range steps", () => {
    expect(response.days.map((d) => d.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(response.days[0]?.steps.map((s) => s.id)).toEqual([uuid(6)]);
    expect(response.days[1]?.steps.map((s) => s.id)).toEqual([uuid(2), uuid(1)]);
    expect(response.days[2]?.steps).toEqual([]);
  });

  it("puts each entry on its day, timed entries by start time before untimed ones, and drops entries outside the range", () => {
    expect(response.days[2]?.events.map((e) => e.id)).toEqual([uuid(13), uuid(12), uuid(11)]);
    expect(response.days[0]?.events).toEqual([]);
  });

  it("answers the contract shape and counts steps and entries for the audit row", () => {
    expect(CalendarResponse.safeParse(response).success).toBe(true);
    expect(calendarCounts(response)).toEqual({ stepCount: 3, eventCount: 3 });
  });

  it("carries each note as an excerpt, not the whole text", () => {
    const long = "λέξη ".repeat(400).trim();
    const calendar = buildCalendar({ from: "2026-12-03", to: "2026-12-03", steps: [], events: [entry(30, "2026-12-03", { note: long })] });
    const note = calendar.days[0]?.events[0]?.note ?? "";
    expect(note.length).toBeLessThan(long.length);
    expect(long.startsWith(note.replace(/…$/, "").trimEnd())).toBe(true);
  });

  it("orders untimed entries of one day by creation time, then id", () => {
    const a = entry(21, "2026-12-03", { createdAt: new Date("2026-12-03T08:00:00Z") });
    const b = entry(22, "2026-12-03", { createdAt: new Date("2026-12-03T07:00:00Z") });
    const c = entry(20, "2026-12-03", { createdAt: new Date("2026-12-03T08:00:00Z") });
    expect([a, b, c].sort(compareCalendarEvents).map((e) => e.id)).toEqual([uuid(22), uuid(20), uuid(21)]);
  });
});
