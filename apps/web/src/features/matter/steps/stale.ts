// What to do with a chain edit whose version is stale (409): somebody saved the chain while the user was editing. The server
// replaces the whole list of open steps, so saving the user's old list on top of the new version would delete the steps a
// colleague added or reopened, overwrite what a colleague changed (including the dates the server moved when a named date
// changed or a step was moved) and revert a colleague's reorder. Pure functions: a diff of the user's list against the live
// steps, and a merge of the user's own edits onto them.
//
// Merge rules. Presence: every live step stays, unless the user removed it and nobody changed it since the user's base; a step
// the colleague removed or completed is dropped from the user's list and reported, never sent. Order: the live order is the
// base order; the user's own reorder is applied only when the colleague did not reorder, and when both did, the live order
// wins and the report says so. A field is the user's only when the user changed it since the base and the live value did not
// move to something else; otherwise the live value stays.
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

export interface GoneStep {
  id: string;
  title: string;
  /** The user had edited the step: that edit is not applied. */
  edited: boolean;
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
  /** Steps of the user's list that somebody removed: they are dropped, an unknown id is never sent. */
  gone: GoneStep[];
  /** The order the list would take, titles live against the user's; `byOther` when a colleague reordered the live steps. */
  order: { live: string[]; mine: string[]; byOther: boolean } | null;
  /** Saving the list as it is would delete, overwrite or reorder something a colleague did. */
  destructive: boolean;
  /** The list as it is differs from what the user sees in more than their own edits: ask before sending it. */
  needsConfirm: boolean;
}

const FIELDS: { field: StepField; read: (step: DraftStep) => FieldValue; key: "title" | "ownerPersonId" | "dueOn" | "isDeadline" }[] = [
  { field: "title", read: (step) => step.title, key: "title" },
  { field: "owner", read: (step) => step.ownerPersonId, key: "ownerPersonId" },
  { field: "date", read: (step) => step.dueOn, key: "dueOn" },
  { field: "deadline", read: (step) => step.isDeadline, key: "isDeadline" },
];

const byId = (steps: DraftStep[]): Map<string, DraftStep> => new Map(steps.flatMap((step) => (step.id ? [[step.id, step] as const] : [])));
const idsOf = (steps: DraftStep[]): string[] => steps.flatMap((step) => (step.id ? [step.id] : []));
const sameFields = (a: DraftStep, b: DraftStep): boolean => FIELDS.every(({ read }) => read(a) === read(b));

function doneIds(live: Chain): Map<string, string> {
  return new Map(live.steps.filter((step) => step.status === "done").map((step) => [step.id, step.title] as const));
}

/** The user's list without the steps that are done or gone in `live`, on the live version: what "save as it is" sends. */
export function withoutVanishedSteps(draft: ChainDraft, live: Chain): ChainDraft {
  const open = new Set(idsOf(draftFromChain(live).steps));
  const rest = draft.steps.filter((step) => !step.id || open.has(step.id));
  return { ...withSteps(draftFromChain(live), rest), baseVersion: live.version };
}

interface Frame {
  liveSteps: DraftStep[];
  liveById: Map<string, DraftStep>;
  baseById: Map<string, DraftStep>;
  draftById: Map<string, DraftStep>;
  done: Map<string, string>;
  /** Ids of steps in the base, the user's list and the live steps alike. */
  common: Set<string>;
  baseOrder: string;
  draftOrder: string;
  liveOrder: string;
  userReordered: boolean;
  colleagueReordered: boolean;
}

function frame(base: ChainDraft, draft: ChainDraft, live: Chain): Frame {
  const liveSteps = draftFromChain(live).steps;
  const liveById = byId(liveSteps);
  const baseById = byId(base.steps);
  const draftById = byId(draft.steps);
  const common = new Set(idsOf(draft.steps).filter((id) => liveById.has(id) && baseById.has(id)));
  const rank = (steps: DraftStep[]) => idsOf(steps).filter((id) => common.has(id)).join(",");
  const baseOrder = rank(base.steps);
  const draftOrder = rank(draft.steps);
  const liveOrder = rank(liveSteps);
  return {
    liveSteps,
    liveById,
    baseById,
    draftById,
    done: doneIds(live),
    common,
    baseOrder,
    draftOrder,
    liveOrder,
    userReordered: draftOrder !== baseOrder,
    colleagueReordered: liveOrder !== baseOrder,
  };
}

/** Steps of the user's list that are no longer live open steps: done by somebody, or removed by somebody. */
function vanished(f: Frame, draft: ChainDraft): { nowDone: StaleDiff["nowDone"]; gone: GoneStep[] } {
  const nowDone: StaleDiff["nowDone"] = [];
  const gone: GoneStep[] = [];
  for (const mine of draft.steps) {
    if (!mine.id || f.liveById.has(mine.id)) continue;
    const before = f.baseById.get(mine.id);
    const doneTitle = f.done.get(mine.id);
    if (doneTitle !== undefined) nowDone.push({ id: mine.id, title: doneTitle });
    else gone.push({ id: mine.id, title: before?.title ?? mine.title, edited: before ? !sameFields(before, mine) : false });
  }
  return { nowDone, gone };
}

/** What saving `draft` on top of `live` would do, given `base`, the list the user started from. */
export function diffStale(base: ChainDraft, draft: ChainDraft, live: Chain): StaleDiff {
  const f = frame(base, draft, live);
  const changedByOther = (id: string): boolean => {
    const before = f.baseById.get(id);
    const now = f.liveById.get(id);
    if (!before || !now) return true;
    return !sameFields(before, now);
  };

  const removed = f.liveSteps
    .filter((step) => step.id && !f.draftById.has(step.id))
    .map((step) => ({ id: step.id as string, title: step.title, isDeadline: step.isDeadline, byOther: changedByOther(step.id as string) }));

  const overwritten: StaleDiff["overwritten"] = [];
  for (const mine of draft.steps) {
    const now = mine.id ? f.liveById.get(mine.id) : undefined;
    if (!mine.id || !now) continue;
    const before = f.baseById.get(mine.id);
    const fields: FieldChange[] = [];
    for (const { field, read } of FIELDS) {
      if (read(now) === read(mine)) continue;
      fields.push({ field, live: read(now), mine: read(mine), byOther: before ? read(before) !== read(now) : true });
    }
    if (fields.length > 0) overwritten.push({ id: mine.id, title: now.title, fields });
  }

  const { nowDone, gone } = vanished(f, draft);
  const added = draft.steps.filter((step) => !step.id);
  // The list as it is carries the user's order for the steps it has: it differs from the live order when somebody reordered
  // (their reorder would be reverted) or when the user did.
  const order =
    f.draftOrder !== f.liveOrder
      ? {
          live: idsOf(f.liveSteps).filter((id) => f.common.has(id)).map((id) => (f.liveById.get(id) as DraftStep).title),
          mine: idsOf(draft.steps).filter((id) => f.common.has(id)).map((id) => (f.draftById.get(id) as DraftStep).title),
          byOther: f.colleagueReordered,
        }
      : null;
  const destructive =
    removed.some((entry) => entry.byOther) || overwritten.some((entry) => entry.fields.some((field) => field.byOther)) || order?.byOther === true;
  return { removed, overwritten, added, nowDone, gone, order, destructive, needsConfirm: destructive || nowDone.length > 0 || gone.length > 0 };
}

export interface Conflict {
  id: string;
  title: string;
  fields: { field: StepField; live: FieldValue; mine: FieldValue }[];
}

export interface Merged {
  draft: ChainDraft;
  /** Fields the user changed that were not applied because somebody else had changed them (or the order was not kept). */
  conflicts: Conflict[];
  /** Live steps kept although the user's list did not have them: a colleague added, reopened or changed them. */
  retained: { id: string; title: string }[];
  nowDone: { id: string; title: string }[];
  /** Steps of the user's list that somebody removed; never sent. */
  gone: GoneStep[];
  /** Both reordered differently: the live order was kept and the user's reorder was not applied. */
  orderNotApplied: boolean;
}

/**
 * The user's own edits applied onto the live steps. Nothing a colleague did is deleted, overwritten or reverted: every live
 * step stays unless the user removed it and nobody touched it; of a step in both lists only the fields the user changed since
 * `base` are applied, and only when the live value did not move to something else; the live order stands unless only the user
 * reordered. Steps the user added are kept, after the live step they followed; steps done or removed meanwhile are dropped and
 * reported. The result can be saved without asking.
 */
export function rebaseOnLive(base: ChainDraft, draft: ChainDraft, live: Chain): Merged {
  const f = frame(base, draft, live);
  const orderNotApplied = f.userReordered && f.colleagueReordered && f.draftOrder !== f.liveOrder;
  // Steps whose place moved in the user's list: when the live order wins, the dates they exchanged with the move go with it.
  const moved = new Set<string>();
  if (orderNotApplied) {
    const rank = (steps: DraftStep[]) => idsOf(steps).filter((id) => f.common.has(id));
    const before = rank(base.steps);
    const after = rank(draft.steps);
    after.forEach((id, index) => {
      if (before[index] !== id) moved.add(id);
    });
  }

  const conflicts: Conflict[] = [];
  const retained: Merged["retained"] = [];
  let items: DraftStep[] = [];
  for (const now of f.liveSteps) {
    const id = now.id as string;
    const mine = f.draftById.get(id);
    const before = f.baseById.get(id);
    if (!mine) {
      const untouched = before !== undefined && sameFields(before, now);
      if (untouched) continue; // the user's removal holds
      retained.push({ id, title: now.title });
      items.push(now);
      continue;
    }
    const start = before ?? now;
    const out: DraftStep = { ...now, key: mine.key, label: mine.label };
    const clash: Conflict["fields"] = [];
    for (const { field, read, key } of FIELDS) {
      if (read(mine) === read(start)) continue; // the user did not change it: the live value stays
      const keptWithOrder = field === "date" && moved.has(id);
      if (!keptWithOrder && (read(now) === read(start) || read(now) === read(mine))) (out as unknown as Record<string, FieldValue>)[key] = read(mine);
      else if (read(now) !== read(mine)) clash.push({ field, live: read(now), mine: read(mine) });
    }
    if (clash.length > 0) conflicts.push({ id, title: now.title, fields: clash });
    items.push(out);
  }

  // The user's own reorder, when nobody else reordered: their sequence fills the places the common steps hold in the live list.
  if (f.userReordered && !f.colleagueReordered) {
    const sequence = idsOf(draft.steps).filter((id) => f.common.has(id) && items.some((item) => item.id === id));
    const slots = items.flatMap((item, index) => (item.id && f.common.has(item.id) ? [index] : []));
    const byItem = new Map(items.map((item) => [item.id, item] as const));
    const next = [...items];
    slots.forEach((slot, index) => {
      const id = sequence[index];
      if (id !== undefined) next[slot] = byItem.get(id) as DraftStep;
    });
    items = next;
  }

  // The user's new steps follow the step they followed in the user's list (or precede the one that followed them, or go last).
  const position = (row: DraftStep) => items.findIndex((item) => (row.id ? item.id === row.id : item.key === row.key));
  draft.steps.forEach((row, index) => {
    if (row.id) return;
    let at = -1;
    for (let back = index - 1; back >= 0 && at < 0; back -= 1) {
      const found = position(draft.steps[back] as DraftStep);
      if (found >= 0) at = found + 1;
    }
    if (at < 0) {
      for (let next = index + 1; next < draft.steps.length && at < 0; next += 1) {
        const found = position(draft.steps[next] as DraftStep);
        if (found >= 0) at = found;
      }
    }
    items.splice(at < 0 ? items.length : at, 0, row);
  });

  const { nowDone, gone } = vanished(f, draft);
  return { draft: { ...withSteps(draftFromChain(live), items), baseVersion: live.version }, conflicts, retained, nowDone, gone, orderNotApplied };
}
