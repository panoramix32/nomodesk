// Categories and templates, framework-free: assembling a template from its rows (SPEC §3, §4.4).
import type { Category, Template, TemplateStep } from "@nomodesk/shared";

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

export function toCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    groupName: row.groupName,
    sortOrder: row.sortOrder,
    archived: row.archived,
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
