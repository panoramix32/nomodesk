// Builder tests of the stale-chain logic: what saving the user's list as it is would do to the steps somebody else saved,
// and the merge of the user's own edits onto the live steps.
import type { Chain, Step } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { draftFromChain, moveInDraft, removeFromDraft, requestOf, updateInDraft, addToDraft } from "./draft";
import { diffStale, rebaseOnLive, withoutVanishedSteps } from "./stale";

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

function chainOf(steps: Step[], version: number): Chain {
  return { id: "0000000c-0000-4000-8000-000000000001", matterId: "0000000b-0000-4000-8000-000000000001", name: "chain", templateId: null, version, steps };
}

const idOf = (position: number) => step(position).id;
const titles = (draft: { steps: { title: string }[] }) => draft.steps.map((row) => row.title);

describe("what saving the user's list as it is would do", () => {
  const base = chainOf([step(1), step(2), step(3)], 1);
  const baseDraft = draftFromChain(base);

  it("lists a step a colleague added as removed and marks a deadline step", () => {
    const live = chainOf([step(1), step(2), step(3), step(4, { title: "colleague deadline", isDeadline: true })], 2);
    const diff = diffStale(baseDraft, baseDraft, live);
    expect(diff.removed).toEqual([{ id: idOf(4), title: "colleague deadline", isDeadline: true, byOther: true }]);
    expect(diff.destructive).toBe(true);
  });

  it("lists a step the user removed that nobody touched as removed, but not as a loss of somebody's change", () => {
    const mine = removeFromDraft(baseDraft, baseDraft.steps[1]!.key).draft;
    const diff = diffStale(baseDraft, mine, chainOf([step(1), step(2), step(3)], 2));
    expect(diff.removed).toEqual([{ id: idOf(2), title: "step 2", isDeadline: false, byOther: false }]);
    expect(diff.destructive).toBe(false);
  });

  it("lists every field of an overwritten step with the live value and the user's value", () => {
    const live = chainOf([step(1), step(2, { title: "renamed", dueOn: "2027-01-14", ownerPersonId: OTHER, isDeadline: true }), step(3)], 2);
    const diff = diffStale(baseDraft, baseDraft, live);
    expect(diff.overwritten).toHaveLength(1);
    expect(diff.overwritten[0]).toMatchObject({ id: idOf(2), title: "renamed" });
    expect(diff.overwritten[0]!.fields).toEqual([
      { field: "title", live: "renamed", mine: "step 2", byOther: true },
      { field: "owner", live: OTHER, mine: OWNER, byOther: true },
      { field: "date", live: "2027-01-14", mine: "2026-12-12", byOther: true },
      { field: "deadline", live: true, mine: false, byOther: true },
    ]);
    expect(diff.destructive).toBe(true);
  });

  it("does not call the user's own edit an overwrite of somebody's change", () => {
    const mine = updateInDraft(baseDraft, baseDraft.steps[0]!.key, { title: "mine" });
    const diff = diffStale(baseDraft, mine, chainOf([step(1), step(2), step(3)], 2));
    expect(diff.overwritten[0]!.fields).toEqual([{ field: "title", live: "step 1", mine: "mine", byOther: false }]);
    expect(diff.destructive).toBe(false);
  });

  it("lists steps only the user has as added", () => {
    const mine = addToDraft(baseDraft, { title: "brand new", ownerPersonId: OWNER, today: "2026-12-14" });
    const diff = diffStale(baseDraft, mine, chainOf([step(1), step(2), step(3)], 2));
    expect(diff.added.map((row) => row.title)).toEqual(["brand new"]);
    expect(diff.destructive).toBe(false);
  });

  it("reports a step that is now done and never sends it", () => {
    const live = chainOf([step(1), step(2, { status: "done", doneAt: "2026-12-14T09:00:00.000Z", doneBy: OTHER }), step(3)], 2);
    const diff = diffStale(baseDraft, baseDraft, live);
    expect(diff.nowDone).toEqual([{ id: idOf(2), title: "step 2" }]);
    expect(diff.removed).toEqual([]);
    const sent = withoutVanishedSteps(baseDraft, live);
    expect(sent.baseVersion).toBe(2);
    expect(requestOf(sent).steps.map((row) => row.id)).toEqual([idOf(1), idOf(3)]);
  });
});

describe("merging the user's edits onto the live steps", () => {
  const base = chainOf([step(1), step(2), step(3)], 1);
  const baseDraft = draftFromChain(base);

  it("keeps a step a colleague reopened or added and applies the user's own field edit", () => {
    const mine = updateInDraft(baseDraft, baseDraft.steps[0]!.key, { title: "my wording" });
    const live = chainOf([step(1), step(2), step(3), step(4, { title: "reopened by colleague" })], 2);
    const merged = rebaseOnLive(baseDraft, mine, live);
    expect(titles(merged.draft)).toEqual(["my wording", "step 2", "step 3", "reopened by colleague"]);
    expect(merged.draft.baseVersion).toBe(2);
    expect(merged.retained.map((row) => row.title)).toEqual(["reopened by colleague"]);
  });

  it("does not send the user's untouched dates over the dates the server moved", () => {
    const mine = updateInDraft(baseDraft, baseDraft.steps[0]!.key, { title: "my wording" });
    const live = chainOf([step(1, { dueOn: "2027-01-14" }), step(2, { dueOn: "2027-02-01" }), step(3)], 2);
    const merged = rebaseOnLive(baseDraft, mine, live);
    expect(merged.draft.steps.map((row) => row.dueOn)).toEqual(["2027-01-14", "2027-02-01", "2026-12-13"]);
    expect(merged.draft.steps[0]!.title).toBe("my wording");
  });

  it("keeps the live value when both changed the same field, and says so", () => {
    const mine = updateInDraft(baseDraft, baseDraft.steps[1]!.key, { dueOn: "2026-12-30" });
    const live = chainOf([step(1), step(2, { dueOn: "2027-01-14" }), step(3)], 2);
    const merged = rebaseOnLive(baseDraft, mine, live);
    expect(merged.draft.steps[1]!.dueOn).toBe("2027-01-14");
    expect(merged.conflicts).toEqual([{ id: idOf(2), title: "step 2", fields: [{ field: "date", live: "2027-01-14", mine: "2026-12-30" }] }]);
  });

  it("applies the user's value when the colleague did not touch that field", () => {
    const mine = updateInDraft(baseDraft, baseDraft.steps[1]!.key, { dueOn: "2026-12-30" });
    const live = chainOf([step(1), step(2, { title: "colleague title" }), step(3)], 2);
    const merged = rebaseOnLive(baseDraft, mine, live);
    expect(merged.draft.steps[1]).toMatchObject({ title: "colleague title", dueOn: "2026-12-30" });
    expect(merged.conflicts).toEqual([]);
  });

  it("keeps the user's removal of a step nobody touched and keeps a step the colleague changed", () => {
    const withoutOne = removeFromDraft(baseDraft, baseDraft.steps[0]!.key).draft;
    const mine = removeFromDraft(withoutOne, withoutOne.steps[0]!.key).draft;
    const live = chainOf([step(1), step(2, { title: "colleague changed it" }), step(3)], 2);
    const merged = rebaseOnLive(baseDraft, mine, live);
    expect(titles(merged.draft)).toEqual(["colleague changed it", "step 3"]);
    expect(merged.retained.map((row) => row.title)).toEqual(["colleague changed it"]);
  });

  it("keeps the user's order and puts a colleague's new step after the step that stood before it", () => {
    const mine = moveInDraft(baseDraft, 0, 1);
    const live = chainOf([step(1), step(2), step(3, { title: "colleague step" }), step(4, { title: "step 3 shadow" })], 2);
    const merged = rebaseOnLive(baseDraft, mine, live);
    expect(titles(merged.draft)).toEqual(["step 2", "step 1", "colleague step", "step 3 shadow"]);
  });

  it("adds the user's new steps and drops steps that are now done", () => {
    const mine = addToDraft(baseDraft, { title: "brand new", ownerPersonId: OWNER, today: "2026-12-14" });
    const live = chainOf([step(1), step(2, { status: "done", doneAt: "2026-12-14T09:00:00.000Z", doneBy: OTHER }), step(3)], 2);
    const merged = rebaseOnLive(baseDraft, mine, live);
    expect(titles(merged.draft)).toEqual(["step 1", "step 3", "brand new"]);
    expect(merged.nowDone).toEqual([{ id: idOf(2), title: "step 2" }]);
  });

  it("sends nothing different from the live steps when the user changed nothing", () => {
    const live = chainOf([step(1, { dueOn: "2027-01-14" }), step(2), step(3), step(4)], 2);
    const merged = rebaseOnLive(baseDraft, baseDraft, live);
    expect(requestOf(merged.draft).steps).toEqual(requestOf(draftFromChain(live)).steps);
  });
});
