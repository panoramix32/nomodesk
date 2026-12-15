// Template instantiation (SPEC §4.4, ADR-10).
import type { OffsetUnit, OwnerMode } from "../common.js";
import { addOffset, rollToWorkingDay } from "./dates.js";

/** The fields of a template step that instantiation reads. `TemplateStep` from the contract satisfies it. */
export interface TemplateStepLike {
  position?: number;
  title: string;
  howNote?: string | null;
  /** Named date the step is anchored to; null or absent = the matter's opening date. */
  anchorId?: string | null;
  /** Label of the named date; used when the step carries no `anchorId`. */
  anchorLabel?: string | null;
  offsetValue: number;
  offsetUnit: OffsetUnit;
  ownerMode: OwnerMode;
  ownerPersonId?: string | null;
  isDeadline: boolean;
}

export interface TemplateAnchorLike {
  id?: string;
  label: string;
}

/** The fields of a template that instantiation reads. `Template` from the contract satisfies it. */
export interface TemplateLike {
  anchors?: readonly TemplateAnchorLike[];
  steps: readonly TemplateStepLike[];
}

export interface InstantiateInput {
  /** Opening date of the matter, `YYYY-MM-DD`. */
  openedOn: string;
  leadPersonId: string;
  /** Named dates keyed by anchor label (anchor id is accepted too); null or missing = left empty. */
  anchorDates: Record<string, string | null>;
}

export interface InstantiatedStep {
  /** 1-based position in the new chain. */
  position: number;
  title: string;
  howNote: string | null;
  ownerPersonId: string;
  /** Null when the step is anchored to a named date that was left empty. */
  dueOn: string | null;
  isDeadline: boolean;
  /** Label of the named date the step hangs on; null = the opening date. */
  anchorLabel: string | null;
  offsetValue: number;
  offsetUnit: OffsetUnit;
  dueSource: "template";
}

/** The offset rule of a step that {@link dueFromAnchor} reads; a template step and a stored chain step both satisfy it. */
export interface DueRule {
  offsetValue: number | null;
  offsetUnit: OffsetUnit | null;
  isDeadline: boolean;
}

/**
 * The one legal-date function (SPEC §4.4, §5.4, AC-DOM-15): the base date plus the step's offset. Months are calendar
 * months clamped to the end of the target month (31/01 + 1 month = 28/02 or 29/02; 29/02 + 12 months = 28/02); an
 * ordinary step that lands on a Saturday or Sunday rolls forward to Monday; a deadline step keeps the exact computed
 * date. Null for a null base, a null offset value or a null unit (a named date left empty, a step without an offset
 * snapshot). Pure civil arithmetic on `YYYY-MM-DD`: no clock, no time zone, so no DST change in Athens can move a day.
 * A base that is not a real date throws a RangeError, as `addOffset` does. `instantiateTemplate` computes every due
 * date through it, and the API uses it for named-date changes, so the browser preview and the server cannot disagree.
 */
export function dueFromAnchor(step: DueRule, base: string | null): string | null {
  if (base === null || step.offsetValue === null || step.offsetUnit === null) return null;
  const computed = addOffset(base, step.offsetValue, step.offsetUnit);
  return step.isDeadline ? computed : rollToWorkingDay(computed);
}

function resolveAnchorLabel(step: TemplateStepLike, anchors: readonly TemplateAnchorLike[]): string | null {
  if (step.anchorId != null) {
    const anchor = anchors.find((a) => a.id === step.anchorId);
    if (!anchor) throw new Error(`Template step "${step.title}" refers to an unknown named date`);
    return anchor.label;
  }
  return step.anchorLabel ?? null;
}

function anchorValue(label: string, anchors: readonly TemplateAnchorLike[], dates: Record<string, string | null>): string | null {
  const id = anchors.find((a) => a.label === label)?.id;
  if (id !== undefined && Object.prototype.hasOwnProperty.call(dates, id)) return dates[id] ?? null;
  if (Object.prototype.hasOwnProperty.call(dates, label)) return dates[label] ?? null;
  return null;
}

/**
 * Steps of a new matter from its template: owner = the lead for `ownerMode = lead`, otherwise the named person;
 * due = base date + offset, where the base is the opening date or the step's named date. Ordinary steps that land on a
 * weekend roll forward to Monday; deadline steps keep the exact computed date. A step whose named date is empty gets
 * no due date.
 */
export function instantiateTemplate(template: TemplateLike, input: InstantiateInput): InstantiatedStep[] {
  const anchors = template.anchors ?? [];
  const ordered = template.steps
    .map((step, index) => ({ step, index }))
    .sort((a, b) => (a.step.position ?? a.index) - (b.step.position ?? b.index) || a.index - b.index);

  return ordered.map(({ step }, i) => {
    const anchorLabel = resolveAnchorLabel(step, anchors);
    const base = anchorLabel === null ? input.openedOn : anchorValue(anchorLabel, anchors, input.anchorDates);
    // An empty named date ("" from a cleared date field of the preview) counts as no date, as it always did here.
    const dueOn = dueFromAnchor(step, base ? base : null);
    const ownerPersonId =
      step.ownerMode === "person" && step.ownerPersonId ? step.ownerPersonId : input.leadPersonId;
    return {
      position: i + 1,
      title: step.title,
      howNote: step.howNote ?? null,
      ownerPersonId,
      dueOn,
      isDeadline: step.isDeadline,
      anchorLabel,
      offsetValue: step.offsetValue,
      offsetUnit: step.offsetUnit,
      dueSource: "template",
    };
  });
}
