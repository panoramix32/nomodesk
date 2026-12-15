// The draft of a template in the browser (SPEC 4.4, 5.2): everything the editor shows, kept as typed text until it is sent.
// Steps point at their named date by a key, not by its label, so renaming a date never orphans a step; the label is
// looked up when the request is built. Moving a step exchanges positions only (the matter page's `moveStep`, which also
// exchanges due dates, has no meaning for a template: there are no dates in a template).
import {
  FIELD_LIMITS,
  type OffsetUnit,
  type SaveTemplateRequest,
  type Template,
} from "@nomodesk/shared";

export const MAX_STEPS = FIELD_LIMITS.templateSteps;
export const MAX_ANCHORS = FIELD_LIMITS.templateAnchors;
export const OFFSET_MAX = 3650;

/** The owner value of a step that follows the lead of the matter. */
export const LEAD_OWNER = "lead";

export interface DraftAnchor {
  key: string;
  label: string;
}

export interface DraftStep {
  key: string;
  title: string;
  howNote: string;
  /** Key of one of the draft's named dates; null counts from the opening date. */
  anchorKey: string | null;
  /** The offset as typed; parsed when the request is built. */
  offset: string;
  unit: OffsetUnit;
  /** `LEAD_OWNER` or the id of a person. */
  owner: string;
  isDeadline: boolean;
}

export interface TemplateDraft {
  name: string;
  categoryId: string;
  anchors: DraftAnchor[];
  steps: DraftStep[];
}

export interface RemovedStep {
  step: DraftStep;
  index: number;
}

let sequence = 0;
export function newKey(prefix: string): string {
  sequence += 1;
  return `${prefix}${sequence}`;
}

export function emptyDraft(categoryId = ""): TemplateDraft {
  return { name: "", categoryId, anchors: [], steps: [] };
}

export function blankStep(anchorKey: string | null = null): DraftStep {
  return {
    key: newKey("s"),
    title: "",
    howNote: "",
    anchorKey,
    offset: "0",
    unit: "days",
    owner: LEAD_OWNER,
    isDeadline: false,
  };
}

/** The editable draft of a stored template (fresh keys). */
export function draftFromTemplate(template: Template): TemplateDraft {
  const anchors: DraftAnchor[] = [...template.anchors]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((anchor) => ({ key: newKey("a"), label: anchor.label }));
  const keyOfLabel = new Map(anchors.map((anchor) => [anchor.label, anchor.key]));
  const steps = [...template.steps]
    .sort((a, b) => a.position - b.position)
    .map<DraftStep>((step) => ({
      key: newKey("s"),
      title: step.title,
      howNote: step.howNote ?? "",
      anchorKey: step.anchorLabel === null ? null : (keyOfLabel.get(step.anchorLabel) ?? null),
      offset: String(step.offsetValue),
      unit: step.offsetUnit,
      owner: step.ownerMode === "person" && step.ownerPersonId ? step.ownerPersonId : LEAD_OWNER,
      isDeadline: step.isDeadline,
    }));
  return { name: template.name, categoryId: template.categoryId, anchors, steps };
}

/** Typed text to the integer the schema wants; anything else is NaN, which the schema refuses. */
export function parseOffset(text: string): number {
  const trimmed = text.trim();
  return /^\d{1,6}$/.test(trimmed) ? Number(trimmed) : Number.NaN;
}

export function anchorLabelOf(draft: TemplateDraft, anchorKey: string | null): string | null {
  if (anchorKey === null) return null;
  const anchor = draft.anchors.find((candidate) => candidate.key === anchorKey);
  return anchor ? anchor.label.trim() : null;
}

/** The whole template as the API takes it (`PUT` replaces everything). `sortOrder` is left out: the API keeps it. */
export function requestOf(draft: TemplateDraft): SaveTemplateRequest {
  return {
    categoryId: draft.categoryId,
    name: draft.name.trim(),
    anchors: draft.anchors.map((anchor) => ({ label: anchor.label.trim() })),
    steps: draft.steps.map((step) => {
      const person = step.owner !== LEAD_OWNER;
      const note = step.howNote.trim();
      return {
        title: step.title.trim(),
        howNote: note === "" ? null : step.howNote.trim(),
        anchorLabel: anchorLabelOf(draft, step.anchorKey),
        offsetValue: parseOffset(step.offset),
        offsetUnit: step.unit,
        ownerMode: person ? "person" : "lead",
        ownerPersonId: person ? step.owner : null,
        isDeadline: step.isDeadline,
      };
    }),
  };
}

/** What two drafts or stored templates are compared by: the content, never the keys or ids. */
interface Content {
  name: string;
  categoryId: string;
  anchors: string[];
  steps: {
    title: string;
    howNote: string;
    anchor: string | null;
    offset: string;
    unit: string;
    owner: string;
    deadline: boolean;
  }[];
}

function contentOfDraft(draft: TemplateDraft): Content {
  return {
    name: draft.name,
    categoryId: draft.categoryId,
    anchors: draft.anchors.map((anchor) => anchor.label),
    steps: draft.steps.map((step) => ({
      title: step.title,
      howNote: step.howNote,
      anchor: anchorLabelOfRaw(draft, step.anchorKey),
      offset: step.offset.trim(),
      unit: step.unit,
      owner: step.owner,
      deadline: step.isDeadline,
    })),
  };
}

function anchorLabelOfRaw(draft: TemplateDraft, anchorKey: string | null): string | null {
  if (anchorKey === null) return null;
  return draft.anchors.find((anchor) => anchor.key === anchorKey)?.label ?? null;
}

export function contentOfTemplate(template: Template): Content {
  return contentOfDraft(draftFromTemplate(template));
}

/** True when the draft differs from the draft it started as. */
export function isDirty(draft: TemplateDraft, original: TemplateDraft): boolean {
  return JSON.stringify(contentOfDraft(draft)) !== JSON.stringify(contentOfDraft(original));
}

/**
 * True when a colleague saved something different from what this editor started with: the content, or the review mark
 * (a colleague who reviewed the template meanwhile changes what saving the steps would do to it).
 */
export function changedBehindOurBack(live: Template, base: Template): boolean {
  return (
    live.reviewedAt !== base.reviewedAt ||
    live.reviewedBy !== base.reviewedBy ||
    JSON.stringify(contentOfTemplate(live)) !== JSON.stringify(contentOfTemplate(base))
  );
}

/** True when the named dates or the steps differ: the only edits that clear the review mark (SPEC 4.4). */
export function stepsChanged(draft: TemplateDraft, original: TemplateDraft): boolean {
  const a = contentOfDraft(draft);
  const b = contentOfDraft(original);
  return JSON.stringify([a.anchors, a.steps]) !== JSON.stringify([b.anchors, b.steps]);
}

// ---- steps ----------------------------------------------------------------------------------------------------------

export function addStep(draft: TemplateDraft): { draft: TemplateDraft; added: DraftStep } | null {
  if (draft.steps.length >= MAX_STEPS) return null;
  const added = blankStep();
  return { draft: { ...draft, steps: [...draft.steps, added] }, added };
}

export function updateStep(draft: TemplateDraft, key: string, change: Partial<Omit<DraftStep, "key">>): TemplateDraft {
  return { ...draft, steps: draft.steps.map((step) => (step.key === key ? { ...step, ...change } : step)) };
}

/** Exchanges the step with its neighbour; at either end nothing changes. */
export function moveStep(draft: TemplateDraft, key: string, direction: -1 | 1): TemplateDraft {
  const index = draft.steps.findIndex((step) => step.key === key);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= draft.steps.length) return draft;
  const steps = [...draft.steps];
  const moved = steps[index] as DraftStep;
  steps[index] = steps[target] as DraftStep;
  steps[target] = moved;
  return { ...draft, steps };
}

export function removeStep(draft: TemplateDraft, key: string): { draft: TemplateDraft; removed: RemovedStep } | null {
  const index = draft.steps.findIndex((step) => step.key === key);
  if (index < 0) return null;
  const step = draft.steps[index] as DraftStep;
  return { draft: { ...draft, steps: draft.steps.filter((candidate) => candidate.key !== key) }, removed: { step, index } };
}

/**
 * Puts a removed step back where it was (or at the end when the list is shorter now). A step that hung on a named date
 * that no longer exists comes back counting from the opening date, and `reanchored` says so.
 */
export function restoreStep(draft: TemplateDraft, removed: RemovedStep): { draft: TemplateDraft; index: number; reanchored: boolean } | null {
  if (draft.steps.length >= MAX_STEPS) return null;
  const anchorGone = removed.step.anchorKey !== null && !draft.anchors.some((anchor) => anchor.key === removed.step.anchorKey);
  const step: DraftStep = anchorGone ? { ...removed.step, anchorKey: null } : removed.step;
  const index = Math.min(removed.index, draft.steps.length);
  const steps = [...draft.steps];
  steps.splice(index, 0, step);
  return { draft: { ...draft, steps }, index, reanchored: anchorGone };
}

// ---- named dates ----------------------------------------------------------------------------------------------------

export function addAnchor(draft: TemplateDraft): { draft: TemplateDraft; added: DraftAnchor } | null {
  if (draft.anchors.length >= MAX_ANCHORS) return null;
  const added: DraftAnchor = { key: newKey("a"), label: "" };
  return { draft: { ...draft, anchors: [...draft.anchors, added] }, added };
}

export function updateAnchor(draft: TemplateDraft, key: string, label: string): TemplateDraft {
  return { ...draft, anchors: draft.anchors.map((anchor) => (anchor.key === key ? { ...anchor, label } : anchor)) };
}

/** Positions (from 1) of the steps that count from the named date. */
export function stepsUsingAnchor(draft: TemplateDraft, key: string): number[] {
  return draft.steps.flatMap((step, index) => (step.anchorKey === key ? [index + 1] : []));
}

/** A named date that a step still refers to cannot be removed; the answer lists the steps that hold it. */
export function removeAnchor(draft: TemplateDraft, key: string): { draft: TemplateDraft } | { blockedBy: number[] } {
  const users = stepsUsingAnchor(draft, key);
  if (users.length > 0) return { blockedBy: users };
  return { draft: { ...draft, anchors: draft.anchors.filter((anchor) => anchor.key !== key) } };
}
