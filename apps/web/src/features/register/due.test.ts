import { describe, expect, it } from "vitest";
import { dueKind } from "./due";

describe("dueKind", () => {
  it("is late before the business date, today on it, tomorrow after one day, later beyond", () => {
    expect(dueKind("2026-12-11", "2026-12-14")).toBe("late");
    expect(dueKind("2026-12-13", "2026-12-14")).toBe("late");
    expect(dueKind("2026-12-14", "2026-12-14")).toBe("today");
    expect(dueKind("2026-12-15", "2026-12-14")).toBe("tomorrow");
    expect(dueKind("2026-12-16", "2026-12-14")).toBe("later");
  });

  it("crosses month and year ends by calendar day", () => {
    expect(dueKind("2027-01-01", "2026-12-31")).toBe("tomorrow");
    expect(dueKind("2026-12-31", "2027-01-01")).toBe("late");
  });
});
