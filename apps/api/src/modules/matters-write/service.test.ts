import { dueFromAnchor } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import {
  anchorRecompute,
  buildMatterPatch,
  codeYear,
  openingAnchorRows,
  openingPeople,
  sameIds,
  type AnchoredStep,
  type EditableMatter,
} from "./service.js";

const step = (over: Partial<AnchoredStep> = {}): AnchoredStep => ({
  id: "s1",
  status: "open",
  dueSource: "template",
  anchorLabel: "Ημερομηνία θανάτου",
  offsetValue: 1,
  offsetUnit: "months",
  isDeadline: true,
  dueOn: null,
  ...over,
});

describe("codeYear", () => {
  it("is the year of the business date of the opening", () => {
    expect(codeYear("2027-01-04")).toBe(2027);
    expect(codeYear("2026-12-31")).toBe(2026);
  });
});

describe("openingPeople", () => {
  it("lists the lead first, then each step owner and each person sent once", () => {
    expect(openingPeople("mt", ["tl", "tl", "np", "mt"], ["np", "da"])).toEqual(["mt", "tl", "np", "da"]);
  });

  it("is the lead alone for a matter without template or people", () => {
    expect(openingPeople("mt", [])).toEqual(["mt"]);
  });
});

describe("openingAnchorRows", () => {
  it("stores every named date of the template, empty when not sent, then the other labels sent", () => {
    expect(openingAnchorRows(["Α", "Β"], { Β: "2026-07-14", Γ: null })).toEqual([
      { label: "Α", valueOn: null },
      { label: "Β", valueOn: "2026-07-14" },
      { label: "Γ", valueOn: null },
    ]);
    expect(openingAnchorRows([], undefined)).toEqual([]);
  });
});

// The dates matter writes computed with their own function before it was replaced one for one by the shared one.
describe("dueFromAnchor, the date function of matter writes", () => {
  it("clamps month arithmetic to the end of the month: 31/01 + 1 month is 28/02, 29/02/2028 + 12 months is 28/02/2029", () => {
    expect(dueFromAnchor({ offsetValue: 1, offsetUnit: "months", isDeadline: true }, "2026-01-31")).toBe("2026-02-28");
    expect(dueFromAnchor({ offsetValue: 1, offsetUnit: "months", isDeadline: true }, "2028-01-31")).toBe("2028-02-29");
    expect(dueFromAnchor({ offsetValue: 12, offsetUnit: "months", isDeadline: true }, "2028-02-29")).toBe("2029-02-28");
  });

  it("rolls an ordinary step from a weekend to Monday and leaves a deadline on its exact date", () => {
    // 2026-07-14 + 4 days = Saturday 2026-07-18
    expect(dueFromAnchor({ offsetValue: 4, offsetUnit: "days", isDeadline: false }, "2026-07-14")).toBe("2026-07-20");
    expect(dueFromAnchor({ offsetValue: 4, offsetUnit: "days", isDeadline: true }, "2026-07-14")).toBe("2026-07-18");
  });

  it("gives no date without a named date or without an offset snapshot", () => {
    expect(dueFromAnchor({ offsetValue: 1, offsetUnit: "months", isDeadline: true }, null)).toBeNull();
    expect(dueFromAnchor({ offsetValue: null, offsetUnit: "months", isDeadline: true }, "2026-07-14")).toBeNull();
    expect(dueFromAnchor({ offsetValue: 1, offsetUnit: null, isDeadline: true }, "2026-07-14")).toBeNull();
  });
});

describe("anchorRecompute", () => {
  const dates = { "Ημερομηνία θανάτου": "2026-07-14" };

  it("moves open template steps anchored to a date sent", () => {
    expect(anchorRecompute([step({ id: "a" }), step({ id: "b", offsetValue: 6 })], dates)).toEqual([
      { id: "a", dueOn: "2026-08-14" },
      { id: "b", dueOn: "2027-01-14" },
    ]);
  });

  it("leaves hand-dated steps, completed steps, steps of another date and unchanged steps alone", () => {
    const steps = [
      step({ id: "manual", dueSource: "manual", dueOn: "2026-09-01" }),
      step({ id: "done", status: "done" }),
      step({ id: "other", anchorLabel: "Άλλη ημερομηνία" }),
      step({ id: "opening", anchorLabel: null }),
      step({ id: "same", dueOn: "2026-08-14" }),
    ];
    expect(anchorRecompute(steps, dates)).toEqual([]);
  });

  it("takes the date away from template steps when the named date is emptied", () => {
    expect(anchorRecompute([step({ id: "a", dueOn: "2026-08-14" })], { "Ημερομηνία θανάτου": null })).toEqual([{ id: "a", dueOn: null }]);
  });
});

describe("buildMatterPatch", () => {
  const current: EditableMatter = {
    title: "Τίτλος",
    categoryId: "c1",
    leadPersonId: "mt",
    counterparty: null,
    dropboxRef: "Πελάτες/Χ",
    rateCents: null,
  };

  it("changes only the fields sent with a new value and names them", () => {
    const { patch, fields } = buildMatterPatch(current, { title: " Νέος τίτλος ", counterparty: "Αντίδικος", rateCents: 20000, categoryId: "c1" });
    expect(patch).toEqual({ title: "Νέος τίτλος", counterparty: "Αντίδικος", rateCents: 20000 });
    expect(fields).toEqual(["title", "counterparty", "rateCents"]);
  });

  it("treats an empty text as clearing it and an equal value as no change", () => {
    expect(buildMatterPatch(current, { dropboxRef: "  " })).toEqual({ patch: { dropboxRef: null }, fields: ["dropboxRef"] });
    expect(buildMatterPatch(current, { title: "Τίτλος", leadPersonId: "mt", rateCents: null })).toEqual({ patch: {}, fields: [] });
  });

  it("changes the lead and clears a rate", () => {
    const rated = { ...current, rateCents: 15000 };
    expect(buildMatterPatch(rated, { leadPersonId: "np", rateCents: null })).toEqual({
      patch: { leadPersonId: "np", rateCents: null },
      fields: ["leadPersonId", "rateCents"],
    });
  });
});

describe("sameIds", () => {
  it("compares id sets regardless of order and repeats", () => {
    expect(sameIds(["a", "b"], ["b", "a", "a"])).toBe(true);
    expect(sameIds(["a"], ["a", "b"])).toBe(false);
    expect(sameIds([], [])).toBe(true);
  });
});
