// What to do with a chain edit whose version is stale (409): somebody saved the chain while the user was editing. The server
// replaces the whole list of open steps, so saving the user's old list on top of the new version would delete the steps a
// colleague added or reopened and overwrite what a colleague changed, including the dates the server moved when a named date
// changed. Pure functions: a diff of the user's list against the live steps, and a merge of the user's own edits onto them.
import type { Chain } from "@nomodesk/shared";
import { draftFromChain, withSteps, type ChainDraft, type DraftStep } from "./draft";

export type StepField = "title" | "owner" | "date" | "deadline";
export type FieldValue = string | boolean | null;

export interface FieldChange {
  field: StepField;
  live: FieldValue;
  mine: FieldValue;
  /** The live value differs from the one the user started from: somebody else changed this field. */
  byOther: boolean;
}

export interface StaleDiff {
  /** Live open steps the user's list does not have: saving it as it is deletes them. */
  removed: { id: string; title: string; isDeadline: boolean; byOther: boolean }[];
  /** Steps in both whose values differ, live value against the user's. */
  overwritten: { id: string; title: string; fields: FieldChange[] }[];
  /** Steps only the user's list has. */
  added: DraftStep[];
  /** Steps of the user's list that are done now: they are dropped from the list, done steps are never sent. */
  nowDone: { id: string; title: string }[];
  /** Saving the list as it is would delete or overwrite something a colleague did. */
  destructive: boolean;
}

const FIELDS: { field: StepField; read: (step: DraftStep) => FieldValue; key: "title" | "ownerPersonId" | "dueOn" | "isDeadline" }[] = [
  { field: "title", read: (step) => step.title, key: "title" },
  { field: "owner", read: (step) => step.ownerPersonId, key: "ownerPersonId" },
  { field: "date", read: (step) => step.dueOn, key: "dueOn" },
  { field: "deadline", read: (step) => step.isDeadline, key: "isDeadline" },
];

const byId = (steps: DraftStep[]): Map<string, DraftStep> => new Map(steps.flatMap((step) => (step.id ? [[step.id, step] as const] : [])));

function doneIds(live: Chain): Map<string, string> {
  return new Map(live.steps.filter((step) => step.status === "done").map((step) => [step.id, step.title] as const));
}

/** The steps of `draft` that are not done in `live`, on the live version: what "save my list as it is" sends. */
export function withoutDoneSteps(draft: ChainDraft, live: Chain): ChainDraft {
  const done = doneIds(live);
  const rest = draft.steps.filter((step) => !(step.id && done.has(step.id)));
  return { ...withSteps(draftFromChain(live), rest), baseVersion: live.version };
}

/** What saving `draft` on top of `live` would do, given `base`, the list the user started from. */
export function diffStale(base: ChainDraft, draft: ChainDraft, live: Chain): StaleDiff {
  const liveSteps = draftFromChain(live).steps;
  const liveById = byId(liveSteps);
  const baseById = byId(base.steps);
  const draftById = byId(draft.steps);
  const done = doneIds(live);

  const changedByOther = (id: string): boolean => {
    const before = baseById.get(id);
    const now = liveById.get(id);
    if (!before || !now) return true;
    return FIELDS.some(({ read }) => read(before) !== read(now));
  };

  const removed = liveSteps
    .filter((step) => step.id && !draftById.has(step.id))
    .map((step) => ({ id: step.id as string, title: step.title, isDeadline: step.isDeadline, byOther: changedByOther(step.id as string) }));

  const overwritten: StaleDiff["overwritten"] = [];
  for (const mine of draft.steps) {
    const now = mine.id ? liveById.get(mine.id) : undefined;
    if (!mine.id || !now) continue;
    const before = baseById.get(mine.id);
    const fields: FieldChange[] = [];
    for (const { field, read } of FIELDS) {
      if (read(now) === read(mine)) continue;
      fields.push({ field, live: read(now), mine: read(mine), byOther: before ? read(before) !== read(now) : true });
    }
    if (fields.length > 0) overwritten.push({ id: mine.id, title: now.title, fields });
  }

  const nowDone = draft.steps.filter((step) => step.id && done.has(step.id)).map((step) => ({ id: step.id as string, title: done.get(step.id as string) as string }));
  const added = draft.steps.filter((step) => !step.id);
  const destructive = removed.some((entry) => entry.byOther) || overwritten.some((entry) => entry.fields.some((field) => field.byOther));
  return { removed, overwritten, added, nowDone, destructive };
}

export interface Conflict {
  id: string;
  title: string;
  fields: { field: StepField; live: FieldValue; mine: FieldValue }[];
}

export interface Merged {
  draft: ChainDraft;
  /** Fields both changed to different values: the live value was kept. */
  conflicts: Conflict[];
  /** Live steps kept although the user's list did not have them: a colleague added, reopened or changed them. */
  retained: { id: string; title: string }[];
  nowDone: { id: string; title: string }[];
}

/**
 * The user's own edits applied onto the live steps. Every live step is kept; of a step in both lists only the fields the user
 * changed since `base` are applied, and only when nobody else changed that field to something else. The user's removal holds
 * for a step nobody touched. Steps the user added are kept; steps that are done now are dropped. Nothing here deletes or
 * overwrites a colleague's change, so the result can be saved without asking.
 */
export function rebaseOnLive(base: ChainDraft, draft: ChainDraft, live: Chain): Merged {
  const fresh = draftFromChain(live);
  const liveById = byId(fresh.steps);
  const baseById = byId(base.steps);
  const draftById = byId(draft.steps);
  const done = doneIds(live);

  const merged: DraftStep[] = [];
  const conflicts: Conflict[] = [];
  const nowDone: Merged["nowDone"] = [];

  for (const mine of draft.steps) {
    if (!mine.id) {
      merged.push(mine);
      continue;
    }
    const now = liveById.get(mine.id);
    if (!now) {
      if (done.has(mine.id)) nowDone.push({ id: mine.id, title: done.get(mine.id) as string });
      continue;
    }
    const before = baseById.get(mine.id) ?? now;
    const out: DraftStep = { ...now, key: mine.key, label: mine.label };
    const clash: Conflict["fields"] = [];
    for (const { field, read, key } of FIELDS) {
      if (read(mine) === read(before)) continue; // the user did not change it: the live value stays
      if (read(now) === read(before) || read(now) === read(mine)) (out as unknown as Record<string, FieldValue>)[key] = read(mine);
      else clash.push({ field, live: read(now), mine: read(mine) });
    }
    if (clash.length > 0) conflicts.push({ id: mine.id, title: now.title, fields: clash });
    merged.push(out);
  }

  // Live steps the user's list lacks: the user's removal holds for a step nobody touched; every other one stays, after the
  // live step that stood before it.
  const retained: Merged["retained"] = [];
  fresh.steps.forEach((step, index) => {
    if (!step.id || draftById.has(step.id)) return;
    const before = baseById.get(step.id);
    const untouched = before !== undefined && FIELDS.every(({ read }) => read(before) === read(step));
    if (untouched) return;
    const predecessors = fresh.steps.slice(0, index).reverse();
    const anchor = predecessors.find((candidate) => merged.some((row) => row.id === candidate.id));
    const at = anchor ? merged.findIndex((row) => row.id === anchor.id) + 1 : 0;
    merged.splice(at, 0, step);
    retained.push({ id: step.id, title: step.title });
  });

  return { draft: { ...withSteps(fresh, merged), baseVersion: live.version }, conflicts, retained, nowDone };
}
