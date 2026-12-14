import { describe, expect, it } from "vitest";
import { instantiateTemplate, type TemplateLike } from "./templates.js";

const LEAD = "00000000-0000-4000-8000-00000000000a";
const OTHER = "00000000-0000-4000-8000-00000000000b";
const ANCHOR = "00000000-0000-4000-8000-0000000000c1";

const notice: TemplateLike = {
  steps: [
    { position: 1, title: "one", offsetValue: 5, offsetUnit: "days", ownerMode: "lead", isDeadline: false },
    { position: 2, title: "two", offsetValue: 10, offsetUnit: "days", ownerMode: "lead", isDeadline: false },
    { position: 3, title: "three", offsetValue: 14, offsetUnit: "days", ownerMode: "person", ownerPersonId: OTHER, isDeadline: false },
    { position: 4, title: "four", offsetValue: 30, offsetUnit: "days", ownerMode: "lead", isDeadline: false },
  ],
};

const inheritance: TemplateLike = {
  anchors: [{ id: ANCHOR, label: "death" }],
  steps: [
    { position: 1, title: "open", howNote: "how", offsetValue: 0, offsetUnit: "days", ownerMode: "lead", isDeadline: false },
    {
      position: 2,
      title: "tax return",
      anchorId: ANCHOR,
      offsetValue: 6,
      offsetUnit: "months",
      ownerMode: "lead",
      isDeadline: true,
    },
  ],
};

describe("template instantiation", () => {
  it("rolls ordinary weekend steps and assigns lead or named owners", () => {
    const steps = instantiateTemplate(notice, { openedOn: "2026-12-14", leadPersonId: LEAD, anchorDates: {} });
    expect(steps.map((s) => s.dueOn)).toEqual(["2026-12-21", "2026-12-24", "2026-12-28", "2027-01-13"]);
    expect(steps.map((s) => s.ownerPersonId)).toEqual([LEAD, LEAD, OTHER, LEAD]);
    expect(steps.map((s) => s.position)).toEqual([1, 2, 3, 4]);
    expect(steps.every((s) => s.dueSource === "template" && s.anchorLabel === null)).toBe(true);
  });

  it("keeps a deadline on its exact computed date even on a Sunday", () => {
    const steps = instantiateTemplate(inheritance, {
      openedOn: "2026-12-14",
      leadPersonId: LEAD,
      anchorDates: { death: "2026-07-17" },
    });
    expect(steps[1]).toMatchObject({ dueOn: "2027-01-17", isDeadline: true, anchorLabel: "death" });
  });

  it("accepts the named date keyed by anchor id as well as by label", () => {
    const steps = instantiateTemplate(inheritance, {
      openedOn: "2026-12-14",
      leadPersonId: LEAD,
      anchorDates: { [ANCHOR]: "2026-07-14" },
    });
    expect(steps[1]?.dueOn).toBe("2027-01-14");
  });

  it("leaves a step without date when its named date is empty", () => {
    for (const anchorDates of [{}, { death: null }] as Array<Record<string, string | null>>) {
      const steps = instantiateTemplate(inheritance, { openedOn: "2026-12-14", leadPersonId: LEAD, anchorDates });
      expect(steps[0]).toMatchObject({ dueOn: "2026-12-14", howNote: "how" });
      expect(steps[1]).toMatchObject({ dueOn: null, anchorLabel: "death" });
    }
  });

  it("anchors by label when the step has no anchor id, and orders by position", () => {
    const template: TemplateLike = {
      steps: [
        { position: 2, title: "b", anchorLabel: "service", offsetValue: 1, offsetUnit: "days", ownerMode: "lead", isDeadline: true },
        { position: 1, title: "a", offsetValue: 0, offsetUnit: "days", ownerMode: "person", ownerPersonId: null, isDeadline: false },
      ],
    };
    const steps = instantiateTemplate(template, {
      openedOn: "2026-12-19",
      leadPersonId: LEAD,
      anchorDates: { service: "2026-12-18" },
    });
    expect(steps.map((s) => s.title)).toEqual(["a", "b"]);
    expect(steps[0]).toMatchObject({ dueOn: "2026-12-21", ownerPersonId: LEAD });
    expect(steps[1]).toMatchObject({ dueOn: "2026-12-19", anchorLabel: "service" });
  });

  it("refuses a step that points at an unknown named date", () => {
    const broken: TemplateLike = {
      anchors: [],
      steps: [{ title: "x", anchorId: ANCHOR, offsetValue: 1, offsetUnit: "days", ownerMode: "lead", isDeadline: false }],
    };
    expect(() => instantiateTemplate(broken, { openedOn: "2026-12-14", leadPersonId: LEAD, anchorDates: {} })).toThrow();
  });
});
