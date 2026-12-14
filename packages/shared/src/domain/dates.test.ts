import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  addOffset,
  compareDates,
  dayOfWeek,
  diffDays,
  isIsoDate,
  rollToWorkingDay,
  timeInAthens,
  todayInAthens,
  yearOf,
} from "./dates.js";

describe("civil date validation", () => {
  it("accepts real dates and refuses impossible or malformed ones", () => {
    expect(isIsoDate("2026-12-14")).toBe(true);
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2026-02-31")).toBe(false);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("2026-1-01")).toBe(false);
    expect(isIsoDate("14/12/2026")).toBe(false);
  });

  it("throws on invalid input instead of guessing", () => {
    expect(() => addDays("2026-02-30", 1)).toThrow(RangeError);
    expect(() => addDays("2026-02-01", 1.5)).toThrow(RangeError);
    expect(() => addOffset("2026-02-01", 1, "weeks" as never)).toThrow(RangeError);
  });
});

describe("day arithmetic", () => {
  it("crosses month and year boundaries", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30"); // across the Athens DST change
  });

  it("knows the weekday", () => {
    expect(dayOfWeek("2026-12-14")).toBe(1);
    expect(dayOfWeek("2026-12-19")).toBe(6);
    expect(dayOfWeek("2026-12-20")).toBe(0);
  });

  it("counts days between dates", () => {
    expect(diffDays("2026-12-01", "2026-12-31")).toBe(30);
    expect(diffDays("2026-12-14", "2026-12-11")).toBe(-3);
    expect(compareDates("2026-12-01", "2026-12-02")).toBe(-1);
    expect(compareDates("2026-12-02", "2026-12-02")).toBe(0);
    expect(yearOf("2027-01-04")).toBe(2027);
  });
});

describe("month arithmetic", () => {
  it("clamps to the last day of shorter months", () => {
    expect(addMonths("2026-08-31", 6)).toBe("2027-02-28");
    expect(addMonths("2027-08-31", 6)).toBe("2028-02-29");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-03-31", 1)).toBe("2026-04-30");
  });

  it("crosses the year boundary in both directions", () => {
    expect(addMonths("2026-07-17", 6)).toBe("2027-01-17");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
    expect(addMonths("2026-11-30", 15)).toBe("2028-02-29");
  });

  it("dispatches offsets by unit", () => {
    expect(addOffset("2026-12-14", 5, "days")).toBe("2026-12-19");
    expect(addOffset("2026-12-14", 1, "months")).toBe("2027-01-14");
  });
});

describe("working-day roll", () => {
  it("moves Saturday and Sunday to Monday and keeps weekdays", () => {
    expect(rollToWorkingDay("2026-12-19")).toBe("2026-12-21");
    expect(rollToWorkingDay("2026-12-20")).toBe("2026-12-21");
    expect(rollToWorkingDay("2026-12-18")).toBe("2026-12-18");
    expect(rollToWorkingDay("2027-01-02")).toBe("2027-01-04");
  });
});

describe("Athens civil date", () => {
  it("uses Europe/Athens, not UTC", () => {
    expect(todayInAthens(new Date("2026-12-14T22:30:00Z"))).toBe("2026-12-15");
    expect(todayInAthens(new Date("2026-12-14T21:59:59Z"))).toBe("2026-12-14");
    expect(todayInAthens(new Date("2026-07-01T21:30:00Z"))).toBe("2026-07-02"); // summer time, UTC+3
    expect(timeInAthens(new Date("2026-12-14T12:05:00Z"))).toBe("14:05");
  });

  it("refuses an invalid instant", () => {
    expect(() => todayInAthens(new Date("not a date"))).toThrow(RangeError);
  });
});
