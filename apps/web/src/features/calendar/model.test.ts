// Builder tests of the calendar's date arithmetic: weeks are complete Monday-to-Sunday, a month of six weeks fits the 62 day
// cap, and every key moves the selection by the amount the selected design describes.
import { describe, expect, it } from "vitest";
import { MAX_RANGE_DAYS, buildMonth, moveSelection, rangeDays, viewFromParam, viewHref, weekRange, weekdayIndex } from "./model";

describe("buildMonth", () => {
  it("shows December 2026 as five weeks from Monday 30/11 to Sunday 03/01", () => {
    const month = buildMonth("2026-12-14");
    expect([month.year, month.month]).toEqual([2026, 12]);
    expect(month.from).toBe("2026-11-30");
    expect(month.to).toBe("2027-01-03");
    expect(month.weeks).toHaveLength(5);
    for (const week of month.weeks) {
      expect(week).toHaveLength(7);
      expect(weekdayIndex(week[0] as string)).toBe(0);
    }
  });

  it("shows a month that starts on a Saturday and ends on a Monday as six complete weeks", () => {
    const month = buildMonth("2026-08-15");
    expect(month.from).toBe("2026-07-27");
    expect(month.to).toBe("2026-09-06");
    expect(month.weeks).toHaveLength(6);
    expect(rangeDays(month.from, month.to)).toBe(42);
    expect(rangeDays(month.from, month.to)).toBeLessThanOrEqual(MAX_RANGE_DAYS);
  });

  it("shows a four week February with no days of other months", () => {
    const month = buildMonth("2027-02-10");
    expect(month.weeks).toHaveLength(4);
    expect(month.from).toBe("2027-02-01");
    expect(month.to).toBe("2027-02-28");
  });

  it("never asks for more than the cap, whatever the month", () => {
    for (let index = 0; index < 120; index += 1) {
      const year = 2024 + Math.floor(index / 12);
      const month = buildMonth(`${year}-${String((index % 12) + 1).padStart(2, "0")}-01`);
      expect(rangeDays(month.from, month.to)).toBeLessThanOrEqual(MAX_RANGE_DAYS);
      expect(rangeDays(month.from, month.to) % 7).toBe(0);
    }
  });
});

describe("moveSelection", () => {
  it("moves by day and week, to the ends of the week, and by month with the day clamped", () => {
    const moves: Array<[string, string, string]> = [
      ["ArrowRight", "2026-12-14", "2026-12-15"],
      ["ArrowLeft", "2026-12-14", "2026-12-13"],
      ["ArrowDown", "2026-12-14", "2026-12-21"],
      ["ArrowUp", "2026-12-14", "2026-12-07"],
      ["Home", "2026-12-16", "2026-12-14"],
      ["End", "2026-12-16", "2026-12-20"],
      ["Home", "2026-12-20", "2026-12-14"],
      ["PageDown", "2026-12-14", "2027-01-14"],
      ["PageUp", "2027-03-31", "2027-02-28"],
      ["ArrowRight", "2026-12-31", "2027-01-01"],
    ];
    for (const [key, from, to] of moves) expect(moveSelection(key, from), `${key} from ${from}`).toBe(to);
  });

  it("leaves other keys alone", () => {
    expect(moveSelection("a", "2026-12-14")).toBeNull();
    expect(moveSelection("Enter", "2026-12-14")).toBeNull();
    expect(moveSelection("Tab", "2026-12-14")).toBeNull();
  });
});

describe("weekRange", () => {
  it("is seven days from the business date, across a month end", () => {
    expect(weekRange("2026-12-29")).toEqual({ from: "2026-12-29", to: "2027-01-04" });
  });
});

describe("the view in the address", () => {
  it("reads week and month, and takes anything else for the month", () => {
    expect(viewFromParam("week")).toBe("week");
    expect(viewFromParam("month")).toBe("month");
    for (const value of [null, undefined, "", "year", "WEEK", "week "]) expect(viewFromParam(value)).toBe("month");
  });

  it("writes the view into the path and keeps the other parameters, replacing an earlier view", () => {
    expect(viewHref("/calendar", new URLSearchParams(), "week")).toBe("/calendar?view=week");
    expect(viewHref("/calendar", new URLSearchParams("view=week"), "month")).toBe("/calendar?view=month");
    expect(viewHref("/calendar", new URLSearchParams("a=1&view=year&b=2"), "week")).toBe("/calendar?a=1&view=week&b=2");
  });
});
