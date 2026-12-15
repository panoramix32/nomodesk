// Builder tests of the chain draft: positions, moves, removal and undo, the proposed date, the PUT body.
import type { Chain, Step } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import {
  addToDraft,
  chainLengthOf,
  draftChainLength,
  draftFromChain,
  isDraftDirty,
  moveInDraft,
  proposedDate,
  removeFromDraft,
  requestOf,
  restoreToDraft,
  updateInDraft,
} from "./draft";

const OWNER = "00000001-0000-4000-8000-000000000001";
const OTHER = "00000001-0000-4000-8000-000000000002";

function step(position: number, patch: Partial<Step> = {}): Step {
  return {
    id: `0000000a-0000-4000-8000-${String(position).padStart(12, "0")}`,
    matterId: "0000000b-0000-4000-8000-000000000001",
    chainId: "0000000c-0000-4000-8000-000000000001",
    position,
    title: `step ${position}`,
    howNote: null,
    ownerPersonId: OWNER,
    dueOn: `2026-12-${String(10 + position).padStart(2, "0")}`,
    isDeadline: false,
    dueSource: "template",
    anchorLabel: null,
    offsetValue: null,
    offsetUnit: null,
    status: "open",
    doneAt: null,
    doneBy: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...patch,
  };
}

const done = (position: number): Partial<Step> => ({ status: "done", doneAt: "2026-12-02T10:00:00.000Z", doneBy: OWNER, position });

function chainOf(steps: Step[], version = 3): Chain {
  return { id: "0000000c-0000-4000-8000-000000000001", matterId: "0000000b-0000-4000-8000-000000000001", name: "chain", templateId: null, version, steps };
}

describe("draftFromChain", () => {
  it("holds the open steps only, in position order, with the chain version", () => {
    const draft = draftFromChain(chainOf([step(1, done(1)), step(3), step(2)], 7));
    expect(draft.baseVersion).toBe(7);
    expect(draft.steps.map((s) => s.title)).toEqual(["step 2", "step 3"]);
    expect(draft.steps.map((s) => s.position)).toEqual([2, 3]);
    expect(draft.steps.every((s) => s.id !== undefined)).toBe(true);
  });

  it("keeps the positions of a seeded chain that starts at 3", () => {
    const draft = draftFromChain(chainOf([step(3), step(4)]));
    expect(draft.steps.map((s) => s.position)).toEqual([3, 4]);
    expect(draft.highest).toBe(4);
  });
});

describe("chain length", () => {
  it("is the greater of the number of steps and the highest position", () => {
    expect(chainLengthOf([step(3), step(4)])).toBe(4);
    expect(chainLengthOf([step(1), step(2), step(3)])).toBe(3);
    expect(chainLengthOf([])).toBe(0);
  });

  it("counts the done steps and the rows of the draft while editing", () => {
    const chain = chainOf([step(1, done(1)), step(2), step(3)]);
    const draft = addToDraft(draftFromChain(chain), { title: "more", ownerPersonId: OWNER, today: undefined });
    expect(draftChainLength(chain, draft)).toBe(4);
  });
});

describe("moveInDraft", () => {
  it("exchanges the two rows with their dates and renumbers from the held positions", () => {
    const draft = draftFromChain(chainOf([step(1, done(1)), step(2), step(3), step(4)]));
    const moved = moveInDraft(draft, 0, 1);
    expect(moved.steps.map((s) => s.title)).toEqual(["step 3", "step 2", "step 4"]);
    expect(moved.steps.map((s) => s.position)).toEqual([2, 3, 4]);
    expect(moved.steps[0]?.dueOn).toBe("2026-12-12");
    expect(moved.steps[1]?.dueOn).toBe("2026-12-13");
  });

  it("lets a deadline keep its own date", () => {
    const draft = draftFromChain(chainOf([step(1), step(2, { isDeadline: true, dueOn: "2027-01-04" })]));
    const moved = moveInDraft(draft, 1, -1);
    expect(moved.steps.map((s) => [s.title, s.dueOn])).toEqual([
      ["step 2", "2027-01-04"],
      ["step 1", "2026-12-11"],
    ]);
  });

  it("does not move past either end", () => {
    const draft = draftFromChain(chainOf([step(1), step(2)]));
    expect(moveInDraft(draft, 0, -1).steps.map((s) => s.title)).toEqual(["step 1", "step 2"]);
    expect(moveInDraft(draft, 1, 1).steps.map((s) => s.title)).toEqual(["step 1", "step 2"]);
  });
});

describe("removing and restoring", () => {
  it("puts a removed row back at its index with its values and the position that index holds", () => {
    const draft = draftFromChain(chainOf([step(1), step(2, { ownerPersonId: OTHER }), step(3)]));
    const { draft: without, removed } = removeFromDraft(draft, draft.steps[1]!.key);
    expect(without.steps.map((s) => s.position)).toEqual([1, 2]);
    const back = restoreToDraft(without, removed!)!;
    expect(back.index).toBe(1);
    expect(back.draft.steps).toEqual(draft.steps);
  });

  it("restores next to the row that stood before it, whatever happened to the list since", () => {
    const draft = draftFromChain(chainOf([step(1), step(2), step(3)]));
    const first = removeFromDraft(draft, draft.steps[1]!.key);
    const moved = moveInDraft(first.draft, 1, -1);
    expect(moved.steps.map((s) => s.title)).toEqual(["step 3", "step 1"]);
    const back = restoreToDraft(moved, first.removed!)!;
    expect(back.draft.steps.map((s) => s.title)).toEqual(["step 3", "step 1", "step 2"]);
    expect(back.index).toBe(2);
  });

  it("restores a row removed out of order next to the nearest row that is still there", () => {
    const draft = draftFromChain(chainOf([step(1), step(2), step(3)]));
    const first = removeFromDraft(draft, draft.steps[2]!.key);
    const second = removeFromDraft(first.draft, first.draft.steps[1]!.key);
    const back = restoreToDraft(second.draft, first.removed!)!;
    expect(back.draft.steps.map((s) => s.title)).toEqual(["step 1", "step 3"]);
  });

  it("restores a first row at the front and a lone row into an empty list", () => {
    const draft = draftFromChain(chainOf([step(1), step(2)]));
    const first = removeFromDraft(draft, draft.steps[0]!.key);
    expect(restoreToDraft(first.draft, first.removed!)!.draft.steps.map((s) => s.title)).toEqual(["step 1", "step 2"]);
    const lone = draftFromChain(chainOf([step(1)]));
    const gone = removeFromDraft(lone, lone.steps[0]!.key);
    expect(restoreToDraft(gone.draft, gone.removed!)!.index).toBe(0);
  });

  it("says it cannot restore when every neighbour is gone, and never duplicates a row", () => {
    const draft = draftFromChain(chainOf([step(1), step(2), step(3)]));
    const first = removeFromDraft(draft, draft.steps[1]!.key);
    const second = removeFromDraft(first.draft, first.draft.steps[0]!.key);
    const third = removeFromDraft(second.draft, second.draft.steps[0]!.key);
    expect(restoreToDraft(third.draft, first.removed!)).toBeNull();
    expect(restoreToDraft(draft, first.removed!)).toBeNull();
  });

  it("ignores a key that is not in the list", () => {
    const draft = draftFromChain(chainOf([step(1)]));
    expect(removeFromDraft(draft, "nope").removed).toBeNull();
  });
});

describe("adding a step", () => {
  it("appends after the highest position with the next number and no id", () => {
    const draft = draftFromChain(chainOf([step(3), step(4)]));
    const next = addToDraft(draft, { title: "new", ownerPersonId: OWNER, today: undefined });
    expect(next.steps.at(-1)).toMatchObject({ title: "new", position: 5, isDeadline: false, howNote: null });
    expect(next.steps.at(-1)?.id).toBeUndefined();
    expect(requestOf(next).steps.at(-1)).not.toHaveProperty("id");
  });

  it("proposes the date one week after the last step, rolled to Monday", () => {
    const friday = draftFromChain(chainOf([step(1, { dueOn: "2026-12-18" })]));
    expect(proposedDate(friday, undefined)).toBe("2026-12-25");
    const thursday = draftFromChain(chainOf([step(1, { dueOn: "2026-12-17" })]));
    expect(proposedDate(thursday, undefined)).toBe("2026-12-24");
    const saturdayResult = draftFromChain(chainOf([step(1, { dueOn: "2026-12-12" })]));
    expect(proposedDate(saturdayResult, undefined)).toBe("2026-12-21");
  });

  it("uses the business date from the API only when no step has a date, and proposes nothing without either", () => {
    const empty = draftFromChain(chainOf([step(1, { dueOn: null })]));
    expect(proposedDate(empty, "2026-12-14")).toBe("2026-12-21");
    expect(proposedDate(empty, undefined)).toBeNull();
  });
});

describe("the PUT body and the changed flag", () => {
  it("carries the version it was made from and every open step in order", () => {
    const draft = updateInDraft(draftFromChain(chainOf([step(1, done(1)), step(2), step(3)], 5)), "0000000a-0000-4000-8000-000000000003", { title: " edited " });
    const body = requestOf(draft);
    expect(body.version).toBe(5);
    expect(body.steps.map((s) => s.title)).toEqual(["step 2", "edited"]);
    expect(body.steps.every((s) => typeof s.id === "string")).toBe(true);
  });

  it("is changed only when what would be sent differs from the chain", () => {
    const original = draftFromChain(chainOf([step(1), step(2)]));
    expect(isDraftDirty(original, original)).toBe(false);
    expect(isDraftDirty(moveInDraft(original, 0, 1), original)).toBe(true);
    const edited = updateInDraft(original, original.steps[0]!.key, { dueOn: "2027-02-01" });
    expect(isDraftDirty(edited, original)).toBe(true);
    const back = updateInDraft(edited, original.steps[0]!.key, { dueOn: original.steps[0]!.dueOn });
    expect(isDraftDirty(back, original)).toBe(false);
  });
});
