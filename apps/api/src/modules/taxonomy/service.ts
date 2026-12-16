// Categories and templates, framework-free: assembling a template from its rows (SPEC §3, §4.4).
import { normalizeGreek, type Category, type Template, type TemplateStep } from "@nomodesk/shared";

export interface CategoryRow {
  id: string;
  name: string;
  groupName: string;
  sortOrder: number;
  archived: boolean;
}

export interface TemplateRow {
  id: string;
  categoryId: string;
  name: string;
  sortOrder: number;
  reviewedAt: Date | null;
  reviewedBy: string | null;
  archived: boolean;
}

export interface AnchorRow {
  id: string;
  templateId: string;
  label: string;
  sortOrder: number;
}

export interface TemplateStepRow {
  id: string;
  templateId: string;
  position: number;
  title: string;
  howNote: string | null;
  anchorId: string | null;
  offsetValue: number;
  offsetUnit: TemplateStep["offsetUnit"];
  ownerMode: TemplateStep["ownerMode"];
  ownerPersonId: string | null;
  isDeadline: boolean;
}

/** A category row with the number of matters of the practice in it, active and archived together (SPEC §5.5). */
export interface CountedCategoryRow extends CategoryRow {
  matterCount: number;
}

/** The answer for one category; `matterCount` is required (a new category passes 0). */
export function toCategory(row: CategoryRow, matterCount: number): Category {
  return {
    id: row.id,
    name: row.name,
    groupName: row.groupName,
    sortOrder: row.sortOrder,
    archived: row.archived,
    matterCount,
  };
}

const byOrder = <T extends { sortOrder: number; id: string }>(a: T, b: T): number =>
  a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Templates with their named dates and steps, in the order of `templates`. Anchors by sort order, steps by position;
 * each step carries the label of its named date (null = the opening date). Rows of other templates are ignored.
 */
export function assembleTemplates(
  templates: readonly TemplateRow[],
  anchors: readonly AnchorRow[],
  steps: readonly TemplateStepRow[],
): Template[] {
  const anchorsOf = new Map<string, AnchorRow[]>();
  const labelOf = new Map<string, string>();
  for (const anchor of anchors) {
    labelOf.set(anchor.id, anchor.label);
    const list = anchorsOf.get(anchor.templateId) ?? [];
    list.push(anchor);
    anchorsOf.set(anchor.templateId, list);
  }
  const stepsOf = new Map<string, TemplateStepRow[]>();
  for (const step of steps) {
    const list = stepsOf.get(step.templateId) ?? [];
    list.push(step);
    stepsOf.set(step.templateId, list);
  }
  return templates.map((t) => ({
    id: t.id,
    categoryId: t.categoryId,
    name: t.name,
    sortOrder: t.sortOrder,
    reviewedAt: t.reviewedAt ? t.reviewedAt.toISOString() : null,
    reviewedBy: t.reviewedBy,
    archived: t.archived,
    anchors: [...(anchorsOf.get(t.id) ?? [])].sort(byOrder).map((a) => ({
      id: a.id,
      label: a.label,
      sortOrder: a.sortOrder,
    })),
    steps: [...(stepsOf.get(t.id) ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((s) => ({
        id: s.id,
        position: s.position,
        title: s.title,
        howNote: s.howNote,
        anchorId: s.anchorId,
        anchorLabel: s.anchorId ? (labelOf.get(s.anchorId) ?? null) : null,
        offsetValue: s.offsetValue,
        offsetUnit: s.offsetUnit,
        ownerMode: s.ownerMode,
        ownerPersonId: s.ownerPersonId,
        isDeadline: s.isDeadline,
      })),
  }));
}

// --- Admin writes (T-23) ----------------------------------------------------------------------------------------------

export interface CategoryPatchInput {
  name?: string | undefined;
  groupName?: string | undefined;
  sortOrder?: number | undefined;
  archived?: boolean | undefined;
}

export type CategorySet = Partial<Pick<CategoryRow, "name" | "groupName" | "sortOrder" | "archived">>;

/** The columns a category edit really changes, and their names (fixed order, for a stable audit meta). */
export function buildCategoryPatch(
  current: CategoryRow,
  input: CategoryPatchInput,
): { set: CategorySet; fields: string[] } {
  const set: CategorySet = {};
  if (input.name !== undefined && input.name !== current.name) set.name = input.name;
  if (input.groupName !== undefined && input.groupName !== current.groupName) set.groupName = input.groupName;
  if (input.sortOrder !== undefined && input.sortOrder !== current.sortOrder) set.sortOrder = input.sortOrder;
  if (input.archived !== undefined && input.archived !== current.archived) set.archived = input.archived;
  return { set, fields: Object.keys(set) };
}

/** `archive` when the edit archives the category, otherwise `update`. */
export function categoryAuditAction(set: CategorySet): "archive" | "update" {
  return set.archived === true ? "archive" : "update";
}

/** True when `name` equals the name of another category, ignoring case, accents and final sigma. */
export function nameTaken(name: string, others: readonly { id: string; name: string }[], exceptId?: string): boolean {
  const key = normalizeGreek(name);
  return others.some((c) => c.id !== exceptId && normalizeGreek(c.name) === key);
}

/** One step of a template as stored and as compared: what the admin chose, nothing derived. */
export interface TemplateStepContent {
  title: string;
  howNote: string | null;
  anchorLabel: string | null;
  offsetValue: number;
  offsetUnit: TemplateStep["offsetUnit"];
  ownerMode: TemplateStep["ownerMode"];
  ownerPersonId: string | null;
  isDeadline: boolean;
}

/** The named dates (in order) and steps (in order) of a template. */
export interface TemplateContent {
  anchors: string[];
  steps: TemplateStepContent[];
}

/** A step of the request, already validated by `SaveTemplateRequest` (zod output). */
export interface TemplateStepInputValue {
  title: string;
  howNote?: string | null | undefined;
  anchorLabel: string | null;
  offsetValue: number;
  offsetUnit: TemplateStep["offsetUnit"];
  ownerMode: TemplateStep["ownerMode"];
  ownerPersonId?: string | null | undefined;
  isDeadline: boolean;
}

function textOrNull(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** The content a save request asks for: a named person only for `ownerMode = person`, an empty note as null. */
export function contentOfRequest(input: {
  anchors: readonly { label: string }[];
  steps: readonly TemplateStepInputValue[];
}): TemplateContent {
  return {
    anchors: input.anchors.map((a) => a.label),
    steps: input.steps.map((s) => ({
      title: s.title,
      howNote: textOrNull(s.howNote),
      anchorLabel: s.anchorLabel ?? null,
      offsetValue: s.offsetValue,
      offsetUnit: s.offsetUnit,
      ownerMode: s.ownerMode,
      ownerPersonId: s.ownerMode === "person" ? (s.ownerPersonId ?? null) : null,
      isDeadline: s.isDeadline,
    })),
  };
}

/** The content of a stored template, in the same form. */
export function contentOfTemplate(template: Template): TemplateContent {
  return {
    anchors: template.anchors.map((a) => a.label),
    steps: template.steps.map((s) => ({
      title: s.title,
      howNote: s.howNote,
      anchorLabel: s.anchorLabel,
      offsetValue: s.offsetValue,
      offsetUnit: s.offsetUnit,
      ownerMode: s.ownerMode,
      ownerPersonId: s.ownerPersonId,
      isDeadline: s.isDeadline,
    })),
  };
}

/** True when the named dates or the steps differ (order included): such a save clears the review mark (SPEC §4.4). */
export function contentChanged(a: TemplateContent, b: TemplateContent): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}

/** Names of the template fields a save changes: `categoryId`, `name`, `sortOrder`, `anchors`, `steps`. */
export function templateChangedFields(
  current: Template,
  input: { categoryId: string; name: string; sortOrder?: number | undefined },
  next: TemplateContent,
): string[] {
  const fields: string[] = [];
  if (input.categoryId !== current.categoryId) fields.push("categoryId");
  if (input.name !== current.name) fields.push("name");
  if (input.sortOrder !== undefined && input.sortOrder !== current.sortOrder) fields.push("sortOrder");
  const before = contentOfTemplate(current);
  if (JSON.stringify(before.anchors) !== JSON.stringify(next.anchors)) fields.push("anchors");
  if (JSON.stringify(before.steps) !== JSON.stringify(next.steps)) fields.push("steps");
  return fields;
}
