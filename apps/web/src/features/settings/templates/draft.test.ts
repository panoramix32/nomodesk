// Builder tests of the template draft: the request it builds, the limits, the order of steps and the named dates.
import { TemplateSchema, type Template } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import {
  LEAD_OWNER,
  MAX_ANCHORS,
  MAX_STEPS,
  addAnchor,
  addStep,
  changedBehindOurBack,
  draftFromTemplate,
  emptyDraft,
  isDirty,
  moveStep,
  parseOffset,
  removeAnchor,
  removeStep,
  requestOf,
  restoreStep,
  stepsChanged,
  updateAnchor,
  updateStep,
  type TemplateDraft,
} from "./draft";

const guid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

function stored(): Template {
  return TemplateSchema.parse({
    id: guid(1),
    categoryId: guid(2),
    name: "Αποδοχή κληρονομιάς",
    sortOrder: 1,
    reviewedAt: "2026-12-14T08:00:00.000Z",
    reviewedBy: guid(3),
    archived: false,
    anchors: [{ id: guid(10), label: "Ημερομηνία θανάτου", sortOrder: 1 }],
    steps: [
      { id: guid(20), position: 1, title: "Πρώτο", howNote: null, anchorId: null, anchorLabel: null, offsetValue: 7, offsetUnit: "days", ownerMode: "lead", ownerPersonId: null, isDeadline: false },
      { id: guid(21), position: 2, title: "Δεύτερο", howNote: "Σημείωση", anchorId: guid(10), anchorLabel: "Ημερομηνία θανάτου", offsetValue: 6, offsetUnit: "months", ownerMode: "person", ownerPersonId: guid(4), isDeadline: true },
    ],
  });
}

function withSteps(count: number): TemplateDraft {
  let draft = emptyDraft(guid(2));
  for (let i = 0; i < count; i += 1) draft = (addStep(draft) as { draft: TemplateDraft }).draft;
  return draft;
}

describe("the draft of a stored template", () => {
  it("round-trips into the request that replaces it, with the named date by its label", () => {
    const draft = draftFromTemplate(stored());
    expect(draft.steps.map((step) => step.owner)).toEqual([LEAD_OWNER, guid(4)]);
    expect(requestOf(draft)).toEqual({
      categoryId: guid(2),
      name: "Αποδοχή κληρονομιάς",
      anchors: [{ label: "Ημερομηνία θανάτου" }],
      steps: [
        { title: "Πρώτο", howNote: null, anchorLabel: null, offsetValue: 7, offsetUnit: "days", ownerMode: "lead", ownerPersonId: null, isDeadline: false },
        { title: "Δεύτερο", howNote: "Σημείωση", anchorLabel: "Ημερομηνία θανάτου", offsetValue: 6, offsetUnit: "months", ownerMode: "person", ownerPersonId: guid(4), isDeadline: true },
      ],
    });
  });

  it("is not dirty until something is typed, and is clean again when the text is put back", () => {
    const original = draftFromTemplate(stored());
    const copy = draftFromTemplate(stored());
    expect(isDirty(copy, original)).toBe(false);
    const first = copy.steps[0]!;
    const edited = updateStep(copy, first.key, { title: "Πρώτο!" });
    expect(isDirty(edited, original)).toBe(true);
    expect(isDirty(updateStep(edited, first.key, { title: "Πρώτο" }), original)).toBe(false);
  });

  it("says that a change of steps or dates, and only that, clears the review mark", () => {
    const original = draftFromTemplate(stored());
    const copy = draftFromTemplate(stored());
    expect(stepsChanged({ ...copy, name: "Άλλο όνομα" }, original)).toBe(false);
    expect(stepsChanged({ ...copy, categoryId: guid(9) }, original)).toBe(false);
    expect(stepsChanged(updateStep(copy, copy.steps[1]!.key, { isDeadline: false }), original)).toBe(true);
    expect(stepsChanged(updateAnchor(copy, copy.anchors[0]!.key, "Άλλη"), original)).toBe(true);
  });

  it("sees a colleague's change by content, not by the ids the API gave", () => {
    const base = stored();
    const reSaved = TemplateSchema.parse({ ...base, steps: base.steps.map((step, i) => ({ ...step, id: guid(90 + i) })) });
    expect(changedBehindOurBack(reSaved, base)).toBe(false);
    const edited = TemplateSchema.parse({ ...base, steps: base.steps.map((step) => (step.position === 1 ? { ...step, title: "Αλλαγμένο" } : step)) });
    expect(changedBehindOurBack(edited, base)).toBe(true);
    expect(changedBehindOurBack(TemplateSchema.parse({ ...base, name: "Νέο όνομα" }), base)).toBe(true);
    expect(changedBehindOurBack(TemplateSchema.parse({ ...base, reviewedAt: null, reviewedBy: null }), base)).toBe(true);
    expect(changedBehindOurBack(TemplateSchema.parse({ ...base, reviewedAt: "2026-12-15T08:00:00.000Z" }), base)).toBe(true);
  });
});

describe("offsets", () => {
  it("accepts whole numbers only; anything else is NaN for the schema to refuse", () => {
    expect(parseOffset(" 12 ")).toBe(12);
    expect(parseOffset("0")).toBe(0);
    for (const text of ["", "1.5", "-1", "1e3", "abc", "1234567"]) expect(Number.isNaN(parseOffset(text))).toBe(true);
  });
});

describe("the limits", () => {
  it("refuses the 31st step and the 6th named date", () => {
    expect(withSteps(MAX_STEPS).steps).toHaveLength(30);
    expect(addStep(withSteps(MAX_STEPS))).toBeNull();
    let draft = emptyDraft();
    for (let i = 0; i < MAX_ANCHORS; i += 1) draft = (addAnchor(draft) as { draft: TemplateDraft }).draft;
    expect(draft.anchors).toHaveLength(5);
    expect(addAnchor(draft)).toBeNull();
  });
});

describe("moving, removing and restoring steps", () => {
  const titled = (): TemplateDraft => {
    let draft = withSteps(3);
    draft = { ...draft, steps: draft.steps.map((step, i) => ({ ...step, title: `S${i + 1}` })) };
    return draft;
  };

  it("exchanges positions and nothing else; at the ends nothing happens", () => {
    const draft = titled();
    const [a, b, c] = draft.steps;
    expect(moveStep(draft, b!.key, -1).steps.map((s) => s.title)).toEqual(["S2", "S1", "S3"]);
    expect(moveStep(draft, b!.key, 1).steps.map((s) => s.title)).toEqual(["S1", "S3", "S2"]);
    expect(moveStep(draft, a!.key, -1)).toBe(draft);
    expect(moveStep(draft, c!.key, 1)).toBe(draft);
    const moved = moveStep(draft, a!.key, 1).steps.find((s) => s.key === a!.key);
    expect(moved).toEqual(a);
  });

  it("puts a removed step back where it was, or at the end when the list got shorter", () => {
    const draft = titled();
    const first = removeStep(draft, draft.steps[1]!.key)!;
    expect(first.draft.steps.map((s) => s.title)).toEqual(["S1", "S3"]);
    expect(restoreStep(first.draft, first.removed)!.draft.steps.map((s) => s.title)).toEqual(["S1", "S2", "S3"]);
    const second = removeStep(first.draft, first.draft.steps[1]!.key)!;
    const third = removeStep(second.draft, second.draft.steps[0]!.key)!;
    expect(restoreStep(third.draft, first.removed)!.index).toBe(0);
    expect(removeStep(draft, "nobody")).toBeNull();
  });

  it("refuses to restore into a full list", () => {
    const full = withSteps(MAX_STEPS);
    const removed = removeStep(full, full.steps[0]!.key)!;
    const refilled = (addStep(removed.draft) as { draft: TemplateDraft }).draft;
    expect(restoreStep(refilled, removed.removed)).toBeNull();
  });

  it("restores a step whose named date is gone as counting from the opening date, and says so", () => {
    const base = (addAnchor(titled()) as { draft: TemplateDraft; added: { key: string } });
    const withDate = updateStep(base.draft, base.draft.steps[0]!.key, { anchorKey: base.added.key });
    const removed = removeStep(withDate, withDate.steps[0]!.key)!;
    const noDate = removeAnchor(removed.draft, base.added.key);
    expect("draft" in noDate).toBe(true);
    const restored = restoreStep((noDate as { draft: TemplateDraft }).draft, removed.removed)!;
    expect(restored.reanchored).toBe(true);
    expect(restored.draft.steps[0]!.anchorKey).toBeNull();
  });
});

describe("named dates", () => {
  it("cannot be removed while a step counts from them, and the answer names the steps", () => {
    const added = addAnchor(withSteps(2))!;
    const draft = updateStep(added.draft, added.draft.steps[1]!.key, { anchorKey: added.added.key });
    expect(removeAnchor(draft, added.added.key)).toEqual({ blockedBy: [2] });
    const freed = updateStep(draft, draft.steps[1]!.key, { anchorKey: null });
    expect("draft" in removeAnchor(freed, added.added.key)).toBe(true);
  });

  it("renaming a date keeps the steps that count from it", () => {
    const added = addAnchor(withSteps(1))!;
    let draft = updateStep(added.draft, added.draft.steps[0]!.key, { anchorKey: added.added.key });
    draft = updateAnchor(draft, added.added.key, "Ημερομηνία γνωστοποίησης");
    expect(requestOf(draft).steps[0]!.anchorLabel).toBe("Ημερομηνία γνωστοποίησης");
  });
});
