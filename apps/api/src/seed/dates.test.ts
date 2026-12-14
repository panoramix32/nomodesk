import { describe, expect, it } from "vitest";
import { addDays, diffDays } from "@nomodesk/shared";
import { athensInstant, PROTOTYPE_TODAY, shiftDate } from "./dates.js";

describe("shiftDate", () => {
  it("leaves the prototype's own day unchanged", () => {
    expect(shiftDate(PROTOTYPE_TODAY, "2026-11-12")).toBe("2026-11-12");
    expect(shiftDate(PROTOTYPE_TODAY, PROTOTYPE_TODAY)).toBe(PROTOTYPE_TODAY);
  });

  it("keeps every offset from the seed day, whatever the seed day", () => {
    for (const today of ["2026-12-14", "2027-02-03", "2027-12-31", "2028-02-29", "2028-03-01", "2030-01-01"]) {
      for (const proto of ["2024-05-14", "2025-10-02", "2026-12-11", "2026-12-14", "2026-12-18", "2027-01-15"]) {
        const shifted = shiftDate(today, proto);
        expect(diffDays(today, shifted)).toBe(diffDays(PROTOTYPE_TODAY, proto));
        expect(addDays(shifted, 0)).toBe(shifted);
      }
    }
  });

  it("lands on real calendar dates on a leap day and on 31 December", () => {
    expect(shiftDate("2028-02-29", "2026-12-14")).toBe("2028-02-29");
    expect(shiftDate("2028-02-29", "2026-12-15")).toBe("2028-03-01");
    expect(shiftDate("2027-12-31", "2026-12-18")).toBe("2028-01-04");
    expect(shiftDate("2027-12-31", "2026-12-11")).toBe("2027-12-28");
  });

  it("refuses a seed day that is not a calendar date", () => {
    expect(() => shiftDate("2027-02-30", "2026-12-14")).toThrow(RangeError);
    expect(() => shiftDate("14/12/2026", "2026-12-14")).toThrow(RangeError);
  });
});

describe("athensInstant", () => {
  it("reads winter wall time as UTC+2 and summer wall time as UTC+3", () => {
    expect(athensInstant("2026-12-14", "09:20").toISOString()).toBe("2026-12-14T07:20:00.000Z");
    expect(athensInstant("2026-07-14", "12:00").toISOString()).toBe("2026-07-14T09:00:00.000Z");
  });

  it("is right on both sides of the change to summer time", () => {
    expect(athensInstant("2027-03-27", "23:30").toISOString()).toBe("2027-03-27T21:30:00.000Z");
    expect(athensInstant("2027-03-28", "10:00").toISOString()).toBe("2027-03-28T07:00:00.000Z");
  });
});
