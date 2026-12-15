// Builder tests of what a failed or refused template save is: fields from the shared schema and from the API, a template
// archived under the editor, and the outcome nobody knows.
import { ApiError, INVALID_RESPONSE_CODE } from "@nomodesk/api-client";
import { PROBLEM_CODES } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { addAnchor, addStep, emptyDraft, requestOf, updateAnchor, updateStep, type TemplateDraft } from "./draft";
import { classifyWriteError, validateRequest } from "./problem";

const make = (status: number, code: string, extra: Partial<ConstructorParameters<typeof ApiError>[0]> = {}) =>
  new ApiError({ status, code, requestId: "req-1", ...extra });

const CATEGORY = "00000000-0000-4000-8000-000000000002";

function oneStep(change: Parameters<typeof updateStep>[2] = {}): TemplateDraft {
  const added = addStep({ ...emptyDraft(CATEGORY), name: "Πρότυπο" })!;
  return updateStep(added.draft, added.added.key, { title: "Βήμα", ...change });
}

describe("checking a draft with the shared schema before it is sent", () => {
  it("accepts a complete draft", () => {
    expect(validateRequest(requestOf(oneStep()))).toEqual({});
  });

  it("marks what is missing: name, category and step title", () => {
    const draft = { ...addStep(emptyDraft())!.draft, name: " " };
    expect(validateRequest(requestOf(draft))).toEqual({ name: "required", categoryId: "required", "steps.0.title": "required" });
  });

  it("refuses an offset that is not a whole number from 0 to 3650", () => {
    for (const offset of ["", "-1", "2.5", "3651", "x"]) {
      expect(validateRequest(requestOf(oneStep({ offset }))), offset).toEqual({ "steps.0.offsetValue": "offset" });
    }
    expect(validateRequest(requestOf(oneStep({ offset: "3650" })))).toEqual({});
  });

  it("refuses control characters in one-line fields and allows tab and line breaks in the note", () => {
    expect(validateRequest(requestOf(oneStep({ title: "Βή\u0007μα" })))).toEqual({ "steps.0.title": "control-character" });
    expect(validateRequest(requestOf(oneStep({ howNote: "α\tβ\nγ" })))).toEqual({});
    expect(validateRequest(requestOf(oneStep({ howNote: "α\u0007β" })))).toEqual({ "steps.0.howNote": "control-character" });
  });

  it("marks a text that cannot be stored", () => {
    expect(validateRequest(requestOf(oneStep({ title: "α\ud800β" })))).toEqual({ "steps.0.title": "encoding" });
  });

  it("marks a named date without a name that a step counts from, and two dates with one name", () => {
    const added = addAnchor(oneStep())!;
    const counted = updateStep(added.draft, added.draft.steps[0]!.key, { anchorKey: added.added.key });
    expect(validateRequest(requestOf(counted))["anchors.0.label"]).toBe("required");
    const twice = addAnchor(updateAnchor(counted, added.added.key, "Ημερομηνία"))!;
    expect(validateRequest(requestOf(updateAnchor(twice.draft, twice.added.key, "Ημερομηνία")))).toMatchObject({ "anchors.1.label": "template.duplicate-anchor" });
  });

  it("marks a step that names a person as owner without choosing one", () => {
    const body = requestOf(oneStep());
    const broken = { ...body, steps: [{ ...body.steps[0]!, ownerMode: "person" as const, ownerPersonId: null }] };
    expect(validateRequest(broken)).toEqual({ "steps.0.ownerPersonId": "template.owner-required" });
  });
});

describe("classifying a failed save", () => {
  it("treats no answer, a server fault and an unreadable success as unknown", () => {
    expect(classifyWriteError(make(0, "network.unreachable"))).toEqual({ kind: "unknown" });
    expect(classifyWriteError(make(503, "internal"))).toEqual({ kind: "unknown" });
    expect(classifyWriteError(make(201, INVALID_RESPONSE_CODE))).toEqual({ kind: "unknown" });
  });

  it("puts a duplicate name on the name field, whether the API names the field or the whole answer", () => {
    const named = make(409, PROBLEM_CODES.validation, { errors: [{ path: "name", code: PROBLEM_CODES.templateDuplicateName }] });
    expect(classifyWriteError(named)).toEqual({ kind: "fields", fields: { name: "template.duplicate-name" } });
    expect(classifyWriteError(make(409, PROBLEM_CODES.templateDuplicateName))).toEqual({ kind: "fields", fields: { name: "template.duplicate-name" } });
  });

  it("puts an unknown owner on its step and an archived category on the category field", () => {
    const owner = make(400, PROBLEM_CODES.validation, { errors: [{ path: "steps.2.ownerPersonId", code: PROBLEM_CODES.personUnknown }] });
    expect(classifyWriteError(owner)).toEqual({ kind: "fields", fields: { "steps.2.ownerPersonId": "person.unknown" } });
    const category = make(400, PROBLEM_CODES.validation, { errors: [{ path: "categoryId", code: PROBLEM_CODES.categoryArchived }] });
    expect(classifyWriteError(category)).toEqual({ kind: "fields", fields: { categoryId: "category.archived" } });
  });

  it("maps the carried text codes and the zod codes of the API to their reasons", () => {
    const error = make(400, PROBLEM_CODES.validation, {
      errors: [
        { path: "steps.0.title", code: "control-character" },
        { path: "steps.1.howNote", code: "encoding" },
        { path: "name", code: "too_big" },
        { path: "steps", code: "too_big" },
        { path: "steps.3.offsetValue", code: "too_big" },
      ],
    });
    expect(classifyWriteError(error)).toEqual({
      kind: "fields",
      fields: {
        "steps.0.title": "control-character",
        "steps.1.howNote": "encoding",
        name: "tooLong",
        steps: "tooMany",
        "steps.3.offsetValue": "offset",
      },
    });
  });

  it("reads a template archived under the editor and a template that is gone", () => {
    expect(classifyWriteError(make(409, PROBLEM_CODES.templateArchived))).toEqual({ kind: "archived" });
    expect(classifyWriteError(make(404, PROBLEM_CODES.notFound))).toEqual({ kind: "gone" });
  });

  it("keeps other refusals as refusals, also a validation error that names no field of the form", () => {
    const forbidden = make(403, PROBLEM_CODES.forbidden);
    expect(classifyWriteError(forbidden)).toEqual({ kind: "refused", error: forbidden });
    const unnamed = make(400, PROBLEM_CODES.validation, { errors: [{ path: "other", code: "x" }] });
    expect(classifyWriteError(unnamed)).toEqual({ kind: "refused", error: unnamed });
    expect(classifyWriteError(new Error("boom"))).toEqual({ kind: "refused", error: null });
  });
});
