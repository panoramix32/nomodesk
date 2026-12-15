// The draft of a chain edit (SPEC 4.4): a copy of the chain's open steps that lives in the browser until "finish" sends it in
// one PUT. Pure functions only. Positions follow the rule of SPEC 4.11: the open steps of the list take, in order, the
// positions the chain's open steps held before the edit (lowest first); a longer list continues after the highest position
// of the chain. Dates are never computed here except the proposal for a new step, which is the last date plus one week.
import type { Chain, ReplaceChainStepsRequest } from "@nomodesk/shared";
import { addDays, moveStep, rollToWorkingDay } from "@nomodesk/shared";

export interface DraftStep {
  /** Stable key of the row: the step id, or `new-<n>` for a step added in this draft. */
  key: string;
  /** Absent for a step added in this draft. */
  id?: string;
  /** The text that names the row's controls; fixed when the row appears so a name does not change while typing. */
  label: string;
  title: string;
  howNote: string | null;
  ownerPersonId: string;
  dueOn: string | null;
  isDeadline: boolean;
  /** Position in the chain, derived from the row's index. */
  position: number;
}

export interface ChainDraft {
  /** The chain version the draft was made from; sent back with the PUT. */
  baseVersion: number;
  /** Positions held by the open steps before the edit, lowest first. */
  slots: number[];
  /** Highest position of the whole chain (done steps included). */
  highest: number;
  steps: DraftStep[];
  /** Counter for the keys of added steps. */
  added: number;
}

export interface RemovedStep {
  step: DraftStep;
  /** Keys of the rows that stood before the step when it was removed, nearest first. */
  after: string[];
  /** Keys of the rows that stood after it, nearest first. */
  before: string[];
}

function positionOf(draft: Pick<ChainDraft, "slots" | "highest">, index: number): number {
  const slot = draft.slots[index];
  return slot ?? draft.highest + (index - draft.slots.length + 1);
}

/** The draft with other rows, positions derived again from the slots. */
export function withSteps(draft: ChainDraft, steps: DraftStep[]): ChainDraft {
  return renumber(draft, steps);
}

function renumber(draft: ChainDraft, steps: DraftStep[]): ChainDraft {
  return { ...draft, steps: steps.map((step, index) => ({ ...step, position: positionOf(draft, index) })) };
}

/** A draft of the open steps of `chain`, in position order. */
export function draftFromChain(chain: Chain): ChainDraft {
  const open = chain.steps
    .filter((step) => step.status === "open")
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const positions = chain.steps.map((step) => step.position ?? 0);
  const draft: ChainDraft = {
    baseVersion: chain.version,
    slots: open.map((step) => step.position ?? 0),
    highest: Math.max(0, ...positions),
    steps: [],
    added: 0,
  };
  return renumber(
    draft,
    open.map((step) => ({
      key: step.id,
      id: step.id,
      label: step.title,
      title: step.title,
      howNote: step.howNote,
      ownerPersonId: step.ownerPersonId,
      dueOn: step.dueOn,
      isDeadline: step.isDeadline,
      position: step.position ?? 0,
    })),
  );
}

/** Chain length of SPEC 4.11: the greater of the number of steps and the highest position. */
export function chainLengthOf(steps: ReadonlyArray<{ position: number | null }>): number {
  return Math.max(steps.length, ...steps.map((step) => step.position ?? 0));
}

/** Chain length while editing: the done steps of the chain plus the draft's rows. */
export function draftChainLength(chain: Chain, draft: ChainDraft): number {
  const done = chain.steps.filter((step) => step.status === "done");
  return chainLengthOf([...done, ...draft.steps]);
}

/** Moves a row one place; two ordinary rows exchange their dates, a deadline row keeps its own (shared `moveStep`). */
export function moveInDraft(draft: ChainDraft, index: number, direction: -1 | 1): ChainDraft {
  return renumber(draft, moveStep(draft.steps, index, direction));
}

export function updateInDraft(draft: ChainDraft, key: string, patch: Partial<Pick<DraftStep, "title" | "ownerPersonId" | "dueOn" | "isDeadline">>): ChainDraft {
  return { ...draft, steps: draft.steps.map((step) => (step.key === key ? { ...step, ...patch } : step)) };
}

export function removeFromDraft(draft: ChainDraft, key: string): { draft: ChainDraft; removed: RemovedStep | null } {
  const index = draft.steps.findIndex((step) => step.key === key);
  if (index < 0) return { draft, removed: null };
  const step = draft.steps[index] as DraftStep;
  const after = draft.steps.slice(0, index).map((row) => row.key).reverse();
  const before = draft.steps.slice(index + 1).map((row) => row.key);
  return { draft: renumber(draft, draft.steps.filter((_, at) => at !== index)), removed: { step, after, before } };
}

/**
 * Puts a removed row back next to the row that stood before it (or, failing that, the one that stood after it), so it is
 * right after later moves. Returns null when the row cannot be placed: a neighbour is known but none is left in the list,
 * or the row is already there. A row that had no neighbour goes first.
 */
export function restoreToDraft(draft: ChainDraft, removed: RemovedStep): { draft: ChainDraft; index: number } | null {
  if (draft.steps.some((row) => row.key === removed.step.key)) return null;
  const keys = draft.steps.map((row) => row.key);
  const afterKey = removed.after.find((key) => keys.includes(key));
  const beforeKey = removed.before.find((key) => keys.includes(key));
  let index: number;
  if (afterKey !== undefined) index = keys.indexOf(afterKey) + 1;
  else if (beforeKey !== undefined) index = keys.indexOf(beforeKey);
  else if (removed.after.length === 0 && removed.before.length === 0) index = 0;
  else return null;
  const steps = [...draft.steps.slice(0, index), removed.step, ...draft.steps.slice(index)];
  return { draft: renumber(draft, steps), index };
}

export interface NewStepInput {
  title: string;
  ownerPersonId: string;
  /** The business date from the API, used only when the list has no date to continue from. */
  today: string | undefined;
}

/** The date proposed for a step added at the end: one week after the last dated step, on a working day. */
export function proposedDate(draft: ChainDraft, today: string | undefined): string | null {
  const last = draft.steps.at(-1);
  const base = last?.dueOn ?? today ?? null;
  return base ? rollToWorkingDay(addDays(base, 7)) : null;
}

export function addToDraft(draft: ChainDraft, input: NewStepInput): ChainDraft {
  const added = draft.added + 1;
  const step: DraftStep = {
    key: `new-${added}`,
    label: input.title,
    title: input.title,
    howNote: null,
    ownerPersonId: input.ownerPersonId,
    dueOn: proposedDate(draft, input.today),
    isDeadline: false,
    position: 0,
  };
  return { ...renumber(draft, [...draft.steps, step]), added };
}

/** The body of the PUT: every open step of the draft in order. Done steps are never sent. */
export function requestOf(draft: ChainDraft): ReplaceChainStepsRequest {
  return {
    version: draft.baseVersion,
    steps: draft.steps.map((step) => ({
      ...(step.id ? { id: step.id } : {}),
      title: step.title.trim(),
      howNote: step.howNote,
      ownerPersonId: step.ownerPersonId,
      dueOn: step.dueOn,
      isDeadline: step.isDeadline,
    })),
  };
}

/** True when the draft would change something: what is sent differs from what the chain held when the draft was made. */
export function isDraftDirty(draft: ChainDraft, original: ChainDraft): boolean {
  return JSON.stringify(requestOf(draft).steps) !== JSON.stringify(requestOf(original).steps);
}
