import { describe, expect, it } from "vitest";
import { describeDue } from "./due";

describe("describeDue", () => {
  it("compares with the business date it is given, not the clock", () => {
    expect(describeDue("2026-12-11", "2026-12-14")).toEqual({ kind: "overdue", date: "11/12" });
    expect(describeDue("2026-12-14", "2026-12-14")).toEqual({ kind: "today" });
    expect(describeDue("2026-12-15", "2026-12-14")).toEqual({ kind: "tomorrow" });
    expect(describeDue("2026-12-18", "2026-12-14")).toEqual({ kind: "date", date: "18/12/2026" });
  });

  it("counts calendar days across a month and a year end", () => {
    expect(describeDue("2027-01-01", "2026-12-31")).toEqual({ kind: "tomorrow" });
    expect(describeDue("2026-12-31", "2027-01-01")).toEqual({ kind: "overdue", date: "31/12" });
  });

  it("shows only the plain date when no business date is known and nothing for a missing date", () => {
    expect(describeDue("2026-12-11", undefined)).toEqual({ kind: "date", date: "11/12/2026" });
    expect(describeDue(null, "2026-12-14")).toEqual({ kind: "none" });
  });
});
