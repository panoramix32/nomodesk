// Rules of steps, framework-free (SPEC §4.1, §4.2, §4.4, §4.6, §4.11).
import { PROBLEM_CODES, type DueSource } from "@nomodesk/shared";
import { problem, type AppError } from "../../lib/problem.js";

/**
 * Problem codes of step writes that the shared contract does not list (`ProblemSchema.code` is an open string). The
 * web maps them to Greek text; T-19/T-21 add them to the errors catalogue.
 */
export const STEP_PROBLEMS = {
  /** `PUT …/steps` names a step id that is not a step of this chain (another chain, a standalone step, unknown). */
  stepUnknown: "chain.step-unknown",
  /** `PUT …/steps` names the same step id twice. */
  stepDuplicate: "chain.step-duplicate",
  /** `PUT …/steps` names a completed step: done steps are never sent, moved or edited by a chain edit. */
  stepDone: "chain.step-done",
  /** An owner that is not an active person of the practice (field error). */
  personUnknown: "person.unknown",
} as const;

/** Quick time is logged on an open step only: a completed one answers 409 `action.done`. */
export function assertOpenForTime(step: { status: string }): void {
  if (step.status !== "open") throw problem(409, PROBLEM_CODES.actionDone);
}

/** The database error behind `value` (Drizzle wraps driver errors in `cause`). */
function driverError(value: unknown): { code?: string; constraint?: string } | null {
  let current: unknown = value;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    const candidate = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (typeof candidate.code === "string") {
      return { code: candidate.code, ...(typeof candidate.constraint === "string" ? { constraint: candidate.constraint } : {}) };
    }
    current = candidate.cause;
  }
  return null;
}

/** True when `error` is the check violation of `events.minutes <= 1440`. */
export function isMinutesLimitViolation(error: unknown): boolean {
  const e = driverError(error);
  return e?.code === "23514" && e.constraint === "events_minutes_check";
}

/** The answer for a quick-time failure: the day limit becomes a 409, anything else is rethrown unchanged. */
export function mapQuickTimeError(error: unknown): unknown {
  return isMinutesLimitViolation(error) ? (problem(409, PROBLEM_CODES.timeDayLimit) satisfies AppError) : error;
}

/** A 400 naming one field (`errors: [{ path, code }]`). */
export function fieldError(path: string, code: string): AppError {
  return problem(400, PROBLEM_CODES.validation, { errors: [{ path, code }] });
}

/** Empty or blank optional text is stored as null. */
export function textOrNull(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

// ---------------------------------------------------------------------------------------------------------------------
// Editing one step (PATCH /actions/:id)
// ---------------------------------------------------------------------------------------------------------------------

/** The stored values of a step that an edit may change. */
export interface EditableStep {
  title: string;
  howNote: string | null;
  ownerPersonId: string;
  dueOn: string | null;
  isDeadline: boolean;
  dueSource: DueSource;
}

export interface StepEdit {
  title?: string | undefined;
  howNote?: string | null | undefined;
  ownerPersonId?: string | undefined;
  dueOn?: string | null | undefined;
  isDeadline?: boolean | undefined;
}

export interface StepPatch {
  title?: string;
  howNote?: string | null;
  ownerPersonId?: string;
  dueOn?: string | null;
  isDeadline?: boolean;
  dueSource?: DueSource;
}

/**
 * The columns an edit changes and their names (for the audit row). An absent key is left alone; a key sent with the
 * stored value changes nothing. A changed due date marks the step `manual`, so a later named date never moves it again.
 */
export function buildStepPatch(current: EditableStep, edit: StepEdit): { patch: StepPatch; fields: string[] } {
  const patch: StepPatch = {};
  const fields: string[] = [];
  if (edit.title !== undefined && edit.title.trim() !== current.title) {
    patch.title = edit.title.trim();
    fields.push("title");
  }
  if (edit.howNote !== undefined && textOrNull(edit.howNote) !== current.howNote) {
    patch.howNote = textOrNull(edit.howNote);
    fields.push("howNote");
  }
  if (edit.ownerPersonId !== undefined && edit.ownerPersonId !== current.ownerPersonId) {
    patch.ownerPersonId = edit.ownerPersonId;
    fields.push("ownerPersonId");
  }
  if (edit.dueOn !== undefined && edit.dueOn !== current.dueOn) {
    patch.dueOn = edit.dueOn;
    fields.push("dueOn");
    if (current.dueSource !== "manual") {
      patch.dueSource = "manual";
      fields.push("dueSource");
    }
  }
  if (edit.isDeadline !== undefined && edit.isDeadline !== current.isDeadline) {
    patch.isDeadline = edit.isDeadline;
    fields.push("isDeadline");
  }
  return { patch, fields };
}

// ---------------------------------------------------------------------------------------------------------------------
// Replacing the open steps of a chain (PUT /matters/:matterId/chains/:chainId/steps)
// ---------------------------------------------------------------------------------------------------------------------

/** A stored step of the chain, as the planner reads it. */
export interface ChainStepState extends EditableStep {
  id: string;
  position: number | null;
  status: "open" | "done";
}

/** One element of the list sent (`id` absent = a new step). */
export interface ChainStepWish {
  id?: string | undefined;
  title: string;
  howNote?: string | null | undefined;
  ownerPersonId: string;
  dueOn: string | null;
  isDeadline: boolean;
}

export interface ChainUpdate {
  id: string;
  /** Changed columns only (position included when it moves); empty = the step stays as it is. */
  patch: StepPatch & { position?: number };
}

export interface ChainInsert {
  position: number;
  title: string;
  howNote: string | null;
  ownerPersonId: string;
  dueOn: string | null;
  isDeadline: boolean;
}

export interface ChainPlan {
  updates: ChainUpdate[];
  inserts: ChainInsert[];
  /** Open steps that the list leaves out: removed. */
  deletes: string[];
  /** Owners that are new to a step (an inserted step, or an existing step whose owner changes): must be active. */
  ownersToCheck: Array<{ index: number; personId: string }>;
}

/**
 * Positions of the open steps after an edit (SPEC §4.11 "Positions after a step edit"): never renumbered from 1 and
 * never on a done step. The steps of the list take, in the order sent, the positions that the chain's open steps held
 * before, lowest first; a longer list continues after the highest position in the chain (done steps included).
 */
export function chainPositions(existing: readonly ChainStepState[], listLength: number): number[] {
  const openPositions = existing
    .filter((s) => s.status === "open" && s.position !== null)
    .map((s) => s.position as number)
    .sort((a, b) => a - b);
  const highest = existing.reduce((max, s) => Math.max(max, s.position ?? 0), 0);
  const positions: number[] = [];
  for (let i = 0; i < listLength; i += 1) {
    positions.push(i < openPositions.length ? (openPositions[i] as number) : highest + (i - openPositions.length) + 1);
  }
  return positions;
}

/**
 * The writes of a chain edit, or the refusal: an id named twice (400), an id that is not a step of this chain (400),
 * a done step (409). Pure: the caller has locked the chain and its steps and checked the version.
 */
export function planChainReplace(existing: readonly ChainStepState[], list: readonly ChainStepWish[]): ChainPlan {
  const byId = new Map(existing.map((s) => [s.id, s]));
  const seen = new Set<string>();
  list.forEach((wish, index) => {
    if (wish.id === undefined) return;
    if (seen.has(wish.id)) throw fieldError(`steps.${index}.id`, STEP_PROBLEMS.stepDuplicate);
    seen.add(wish.id);
    const stored = byId.get(wish.id);
    if (!stored) throw fieldError(`steps.${index}.id`, STEP_PROBLEMS.stepUnknown);
    if (stored.status !== "open") throw problem(409, STEP_PROBLEMS.stepDone, { errors: [{ path: `steps.${index}.id`, code: STEP_PROBLEMS.stepDone }] });
  });

  const positions = chainPositions(existing, list.length);
  const updates: ChainUpdate[] = [];
  const inserts: ChainInsert[] = [];
  const ownersToCheck: ChainPlan["ownersToCheck"] = [];
  list.forEach((wish, index) => {
    const position = positions[index] as number;
    if (wish.id === undefined) {
      inserts.push({
        position,
        title: wish.title.trim(),
        howNote: textOrNull(wish.howNote),
        ownerPersonId: wish.ownerPersonId,
        dueOn: wish.dueOn,
        isDeadline: wish.isDeadline,
      });
      ownersToCheck.push({ index, personId: wish.ownerPersonId });
      return;
    }
    const stored = byId.get(wish.id) as ChainStepState;
    const { patch } = buildStepPatch(stored, wish);
    const full: ChainUpdate["patch"] = { ...patch };
    if (stored.position !== position) full.position = position;
    if (patch.ownerPersonId !== undefined) ownersToCheck.push({ index, personId: patch.ownerPersonId });
    updates.push({ id: wish.id, patch: full });
  });
  const deletes = existing.filter((s) => s.status === "open" && !seen.has(s.id)).map((s) => s.id);
  return { updates, inserts, deletes, ownersToCheck };
}
