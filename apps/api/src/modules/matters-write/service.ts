// Rules of matter writes, framework-free (SPEC §4.4, §4.5, §4.6, §6.1): who is on a new matter, which named dates it
// stores, what an edit changes, and which steps a named date moves. Civil dates only (`YYYY-MM-DD`, the business date
// of the Europe/Athens clock); month arithmetic clamps to the last day of the month (`addMonths`).
import {
  addOffset,
  rollToWorkingDay,
  yearOf,
  type DueSource,
  type OffsetUnit,
  type StepStatus,
} from "@nomodesk/shared";

/** Problem codes of matter writes that the shared contract does not list (field errors of a 400). */
export const MATTER_PROBLEMS = {
  /** A person that is not an active person of the practice. */
  personUnknown: "person.unknown",
  /** The lead must be a user of the office, not an external associate. */
  leadNotUser: "person.not-user",
  /** A people list that leaves out the matter's lead. */
  leadRequired: "matter.lead-required",
  categoryArchived: "category.archived",
  templateArchived: "template.archived",
  /** The template does not belong to the chosen category. */
  templateCategory: "template.category-mismatch",
} as const;

/** The year of a matter code: the Athens year of the opening date (SPEC §4.5). */
export function codeYear(openedOn: string): number {
  return yearOf(openedOn);
}

/** Distinct ids, in first-seen order. */
export function distinctIds(ids: Iterable<string>): string[] {
  return [...new Set(ids)];
}

/**
 * The people of a new matter: the lead, then the owners of the template's steps, then the people sent (the prototype's
 * `openMatter`: lead first, every step owner joins the matter).
 */
export function openingPeople(leadPersonId: string, stepOwnerIds: readonly string[], peopleIds: readonly string[] = []): string[] {
  return distinctIds([leadPersonId, ...stepOwnerIds, ...peopleIds]);
}

/**
 * The named dates a new matter stores: one row per named date of its template, in the template's order, with the date
 * sent or null (left empty); then any further label sent, in the order sent.
 */
export function openingAnchorRows(
  templateLabels: readonly string[],
  anchorDates: Readonly<Record<string, string | null>> = {},
): Array<{ label: string; valueOn: string | null }> {
  const rows = templateLabels.map((label) => ({ label, valueOn: anchorDates[label] ?? null }));
  for (const [label, valueOn] of Object.entries(anchorDates)) {
    if (!templateLabels.includes(label)) rows.push({ label, valueOn: valueOn ?? null });
  }
  return rows;
}

/** The fields of a step that recomputation reads (snapshots taken when the step was created from the template). */
export interface AnchoredStep {
  id: string;
  status: StepStatus;
  dueSource: DueSource;
  anchorLabel: string | null;
  offsetValue: number | null;
  offsetUnit: OffsetUnit | null;
  isDeadline: boolean;
  dueOn: string | null;
}

/**
 * Due date of a template step anchored to a named date (SPEC §4.4): the named date plus the offset; an ordinary step
 * that lands on a weekend rolls forward to Monday, a deadline keeps the exact date; an empty named date gives no date.
 */
export function anchoredDue(
  step: Pick<AnchoredStep, "offsetValue" | "offsetUnit" | "isDeadline">,
  valueOn: string | null,
): string | null {
  if (valueOn === null || step.offsetValue === null || step.offsetUnit === null) return null;
  const computed = addOffset(valueOn, step.offsetValue, step.offsetUnit);
  return step.isDeadline ? computed : rollToWorkingDay(computed);
}

/**
 * The steps a change of named dates moves, with their new dates: open steps anchored to one of the dates sent whose
 * `due_source` is still `template`. A step whose date was set by hand (`manual`) and a completed step keep theirs.
 * A step whose date does not change is left out (nothing to write).
 */
export function anchorRecompute(
  steps: readonly AnchoredStep[],
  dates: Readonly<Record<string, string | null>>,
): Array<{ id: string; dueOn: string | null }> {
  const moves: Array<{ id: string; dueOn: string | null }> = [];
  for (const step of steps) {
    if (step.status !== "open" || step.dueSource !== "template" || step.anchorLabel === null) continue;
    if (!Object.prototype.hasOwnProperty.call(dates, step.anchorLabel)) continue;
    if (step.offsetValue === null || step.offsetUnit === null) continue;
    const dueOn = anchoredDue(step, dates[step.anchorLabel] ?? null);
    if (dueOn !== step.dueOn) moves.push({ id: step.id, dueOn });
  }
  return moves;
}

/** The stored values of a matter that `PATCH /matters/:id` may change. */
export interface EditableMatter {
  title: string;
  categoryId: string;
  leadPersonId: string;
  counterparty: string | null;
  dropboxRef: string | null;
  rateCents: number | null;
}

export interface MatterEdit {
  title?: string | undefined;
  categoryId?: string | undefined;
  leadPersonId?: string | undefined;
  counterparty?: string | null | undefined;
  dropboxRef?: string | null | undefined;
  rateCents?: number | null | undefined;
}

export type MatterPatch = Partial<EditableMatter>;

const textOrNull = (value: string | null | undefined): string | null => {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
};

/** The columns an edit changes and their names. An absent key is left alone; a value equal to the stored one is no change. */
export function buildMatterPatch(current: EditableMatter, edit: MatterEdit): { patch: MatterPatch; fields: string[] } {
  const patch: MatterPatch = {};
  const fields: string[] = [];
  if (edit.title !== undefined && edit.title.trim() !== current.title) {
    patch.title = edit.title.trim();
    fields.push("title");
  }
  if (edit.categoryId !== undefined && edit.categoryId !== current.categoryId) {
    patch.categoryId = edit.categoryId;
    fields.push("categoryId");
  }
  if (edit.leadPersonId !== undefined && edit.leadPersonId !== current.leadPersonId) {
    patch.leadPersonId = edit.leadPersonId;
    fields.push("leadPersonId");
  }
  if (edit.counterparty !== undefined && textOrNull(edit.counterparty) !== current.counterparty) {
    patch.counterparty = textOrNull(edit.counterparty);
    fields.push("counterparty");
  }
  if (edit.dropboxRef !== undefined && textOrNull(edit.dropboxRef) !== current.dropboxRef) {
    patch.dropboxRef = textOrNull(edit.dropboxRef);
    fields.push("dropboxRef");
  }
  if (edit.rateCents !== undefined && edit.rateCents !== current.rateCents) {
    patch.rateCents = edit.rateCents;
    fields.push("rateCents");
  }
  return { patch, fields };
}

/** True when the two id lists hold the same ids (order and repeats ignored). */
export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((id) => right.has(id));
}

export { textOrNull as matterTextOrNull };
