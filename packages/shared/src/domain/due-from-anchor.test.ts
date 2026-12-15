import { describe, expect, it } from "vitest";
import { addOffset, rollToWorkingDay } from "./dates.js";
import { dueFromAnchor, instantiateTemplate, type DueRule } from "./templates.js";

const days = (offsetValue: number, isDeadline = false): DueRule => ({ offsetValue, offsetUnit: "days", isDeadline });
const months = (offsetValue: number, isDeadline = false): DueRule => ({ offsetValue, offsetUnit: "months", isDeadline });

/** `anchoredDue` of apps/api matters-write, as built in wave 2 (the reference the shared function replaces). */
function anchoredDueAsBuilt(step: DueRule, valueOn: string | null): string | null {
  if (valueOn === null || step.offsetValue === null || step.offsetUnit === null) return null;
  const computed = addOffset(valueOn, step.offsetValue, step.offsetUnit);
  return step.isDeadline ? computed : rollToWorkingDay(computed);
}

/** The due date `instantiateTemplate` computed inline before wave 3 (the second reference). */
function templateDueAsBuilt(step: { offsetValue: number; offsetUnit: "days" | "months"; isDeadline: boolean }, base: string | null): string | null {
  let dueOn: string | null = null;
  if (base) {
    const computed = addOffset(base, step.offsetValue, step.offsetUnit);
    dueOn = step.isDeadline ? computed : rollToWorkingDay(computed);
  }
  return dueOn;
}

describe("dueFromAnchor", () => {
  it("gives the dates of the matters-write unit tests of wave 2, case for case", () => {
    expect(dueFromAnchor(months(1, true), "2026-01-31")).toBe("2026-02-28");
    expect(dueFromAnchor(months(1, true), "2028-01-31")).toBe("2028-02-29");
    expect(dueFromAnchor(months(12, true), "2028-02-29")).toBe("2029-02-28");
    expect(dueFromAnchor(days(4), "2026-07-14")).toBe("2026-07-20");
    expect(dueFromAnchor(days(4, true), "2026-07-14")).toBe("2026-07-18");
    expect(dueFromAnchor(months(1, true), null)).toBeNull();
    expect(dueFromAnchor({ offsetValue: null, offsetUnit: "months", isDeadline: true }, "2026-07-14")).toBeNull();
    expect(dueFromAnchor({ offsetValue: 1, offsetUnit: null, isDeadline: true }, "2026-07-14")).toBeNull();
  });

  it("clamps months at the edges: 31/08 + 6 months, 31/01 + 1 month in a common and a leap year, 29/02 + 12 months", () => {
    expect(dueFromAnchor(months(6, true), "2026-08-31")).toBe("2027-02-28");
    expect(dueFromAnchor(months(6, true), "2027-08-31")).toBe("2028-02-29");
    expect(dueFromAnchor(months(1, true), "2027-01-31")).toBe("2027-02-28");
    expect(dueFromAnchor(months(12, true), "2024-02-29")).toBe("2025-02-28");
    expect(dueFromAnchor(months(48, true), "2024-02-29")).toBe("2028-02-29");
    expect(dueFromAnchor(months(1, true), "2026-03-31")).toBe("2026-04-30");
    expect(dueFromAnchor(months(13, true), "2026-12-31")).toBe("2028-01-31");
  });

  it("rolls an ordinary step from Saturday or Sunday to Monday and never rolls a deadline", () => {
    // 2027-02-28 is a Sunday.
    expect(dueFromAnchor(months(6), "2026-08-31")).toBe("2027-03-01");
    expect(dueFromAnchor(months(6, true), "2026-08-31")).toBe("2027-02-28");
    // 2026-12-19 is a Saturday, 2026-12-20 a Sunday, 2026-12-18 a Friday.
    expect(dueFromAnchor(days(5), "2026-12-14")).toBe("2026-12-21");
    expect(dueFromAnchor(days(6), "2026-12-14")).toBe("2026-12-21");
    expect(dueFromAnchor(days(4), "2026-12-14")).toBe("2026-12-18");
    expect(dueFromAnchor(days(5, true), "2026-12-14")).toBe("2026-12-19");
    expect(dueFromAnchor(days(6, true), "2026-12-14")).toBe("2026-12-20");
  });

  it("is untouched by the Athens clock changes (last Sunday of March and of October)", () => {
    // 2026-03-29 and 2026-10-25 are the DST Sundays in Athens; one day before or after each is still exactly one day.
    expect(dueFromAnchor(days(1, true), "2026-03-28")).toBe("2026-03-29");
    expect(dueFromAnchor(days(1, true), "2026-03-29")).toBe("2026-03-30");
    expect(dueFromAnchor(days(1), "2026-03-28")).toBe("2026-03-30");
    expect(dueFromAnchor(days(1, true), "2026-10-24")).toBe("2026-10-25");
    expect(dueFromAnchor(days(1, true), "2026-10-25")).toBe("2026-10-26");
    expect(dueFromAnchor(days(1), "2026-10-24")).toBe("2026-10-26");
    expect(dueFromAnchor(days(7, true), "2026-03-25")).toBe("2026-04-01");
    expect(dueFromAnchor(days(7, true), "2026-10-22")).toBe("2026-10-29");
    expect(dueFromAnchor(months(1, true), "2026-02-28")).toBe("2026-03-28");
    expect(dueFromAnchor(months(1, true), "2026-09-25")).toBe("2026-10-25");
  });

  it("keeps an offset of zero on the base, rolled only for an ordinary step", () => {
    expect(dueFromAnchor(days(0), "2026-12-19")).toBe("2026-12-21");
    expect(dueFromAnchor(days(0, true), "2026-12-19")).toBe("2026-12-19");
    expect(dueFromAnchor(months(0), "2026-12-16")).toBe("2026-12-16");
  });

  it("throws on a base that is not a real date, as the wave 2 function did", () => {
    expect(() => dueFromAnchor(days(1), "2026-02-30")).toThrow(RangeError);
    expect(() => dueFromAnchor(days(1), "")).toThrow(RangeError);
    expect(() => anchoredDueAsBuilt(days(1), "")).toThrow(RangeError);
  });

  it("equals both wave 2 computations on every day of 2024 to 2028 for a spread of offsets and both step kinds", () => {
    let compared = 0;
    const offsets: DueRule[] = [];
    for (const value of [0, 1, 2, 5, 6, 10, 30, 365]) offsets.push(days(value), days(value, true));
    for (const value of [1, 2, 6, 12, 13, 24]) offsets.push(months(value), months(value, true));
    for (let base = "2024-01-01"; base <= "2028-12-31"; base = addOffset(base, 1, "days")) {
      for (const rule of offsets) {
        const expected = anchoredDueAsBuilt(rule, base);
        expect(dueFromAnchor(rule, base)).toBe(expected);
        expect(templateDueAsBuilt(rule as { offsetValue: number; offsetUnit: "days" | "months"; isDeadline: boolean }, base)).toBe(expected);
        compared += 1;
      }
    }
    expect(compared).toBe(1827 * offsets.length);
  });
});

describe("instantiateTemplate through dueFromAnchor", () => {
  const template = {
    anchors: [{ label: "service" }],
    steps: [
      { title: "a", offsetValue: 6, offsetUnit: "months" as const, ownerMode: "lead" as const, isDeadline: false, anchorLabel: "service" },
      { title: "b", offsetValue: 6, offsetUnit: "months" as const, ownerMode: "lead" as const, isDeadline: true, anchorLabel: "service" },
      { title: "c", offsetValue: 5, offsetUnit: "days" as const, ownerMode: "lead" as const, isDeadline: false },
    ],
  };

  it("gives each step the date of dueFromAnchor on its base", () => {
    const steps = instantiateTemplate(template, { openedOn: "2026-12-14", leadPersonId: "lead", anchorDates: { service: "2026-08-31" } });
    expect(steps.map((step) => step.dueOn)).toEqual(["2027-03-01", "2027-02-28", "2026-12-21"]);
  });

  it("treats an empty or missing named date as no date, as the preview always did", () => {
    const variants: Array<Record<string, string | null>> = [{ service: "" }, { service: null }, {}];
    for (const anchorDates of variants) {
      const steps = instantiateTemplate(template, { openedOn: "2026-12-14", leadPersonId: "lead", anchorDates });
      expect(steps.map((step) => step.dueOn)).toEqual([null, null, "2026-12-21"]);
    }
  });
});
