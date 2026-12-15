// Builder tests of the merge of a stale chain edit: steps a colleague removed, the order of the steps, and invariants over
// many seeded scenarios (the user edits, removes, moves and adds; the colleague edits, removes, moves, adds and completes).
import type { Chain, Step } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { addToDraft, draftFromChain, moveInDraft, removeFromDraft, requestOf, updateInDraft, type ChainDraft, type DraftStep } from "./draft";
import { diffStale, rebaseOnLive, withoutVanishedSteps } from "./stale";

const OWNERS = ["00000001-0000-4000-8000-000000000001", "00000001-0000-4000-8000-000000000002", "00000001-0000-4000-8000-000000000003"];

const hex = (n: number) => String(n).padStart(12, "0");
function mk(n: number, position: number, patch: Partial<Step> = {}): Step {
  return {
    id: `0000000a-0000-4000-8000-${hex(n)}`,
    matterId: "0000000b-0000-4000-8000-000000000001",
    chainId: "0000000c-0000-4000-8000-000000000001",
    position,
    title: `step ${n}`,
    howNote: null,
    ownerPersonId: OWNERS[0]!,
    dueOn: `2026-12-${String(10 + n).padStart(2, "0")}`,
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
const chainOf = (steps: Step[], version: number): Chain => ({
  id: "0000000c-0000-4000-8000-000000000001",
  matterId: "0000000b-0000-4000-8000-000000000001",
  name: "chain",
  templateId: null,
  version,
  steps,
});
const idOf = (n: number) => mk(n, n).id;
const titles = (draft: { steps: { title: string }[] }) => draft.steps.map((row) => row.title);
const base3 = chainOf([mk(1, 1), mk(2, 2), mk(3, 3)], 1);

describe("a step the colleague removed", () => {
  it("is reported with the user's lost edit, never sent and never re-created", () => {
    const baseDraft = draftFromChain(base3);
    const edited = updateInDraft(baseDraft, baseDraft.steps[0]!.key, { title: "my wording" });
    const mine = removeFromDraft(edited, edited.steps[1]!.key).draft;
    const live = chainOf([mk(2, 2, { dueOn: "2027-01-14" }), mk(3, 3)], 2);
    const merged = rebaseOnLive(baseDraft, mine, live);
    expect(titles(merged.draft)).toEqual(["step 2", "step 3"]);
    expect(merged.draft.steps[0]!.dueOn).toBe("2027-01-14");
    expect(merged.gone).toEqual([{ id: idOf(1), title: "step 1", edited: true }]);
    expect(requestOf(merged.draft).steps.map((row) => row.id)).not.toContain(idOf(1));
  });

  it("is reported in the diff, and the save as it is does not send its id", () => {
    const baseDraft = draftFromChain(base3);
    const mine = updateInDraft(baseDraft, baseDraft.steps[0]!.key, { title: "my wording" });
    const live = chainOf([mk(2, 2), mk(3, 3)], 2);
    const diff = diffStale(baseDraft, mine, live);
    expect(diff.gone).toEqual([{ id: idOf(1), title: "step 1", edited: true }]);
    expect(diff.needsConfirm).toBe(true);
    expect(requestOf(withoutVanishedSteps(mine, live)).steps.map((row) => row.id)).toEqual([idOf(2), idOf(3)]);
  });

  it("is reported in one line when the user had not touched it", () => {
    const baseDraft = draftFromChain(base3);
    const merged = rebaseOnLive(baseDraft, baseDraft, chainOf([mk(1, 1), mk(3, 3)], 2));
    expect(merged.gone).toEqual([{ id: idOf(2), title: "step 2", edited: false }]);
    expect(titles(merged.draft)).toEqual(["step 1", "step 3"]);
  });

  it("is not reported when the user removed it too", () => {
    const baseDraft = draftFromChain(base3);
    const mine = removeFromDraft(baseDraft, baseDraft.steps[1]!.key).draft;
    expect(rebaseOnLive(baseDraft, mine, chainOf([mk(1, 1), mk(3, 3)], 2)).gone).toEqual([]);
  });
});

describe("the order of the steps", () => {
  const swapped = chainOf([mk(1, 1), mk(3, 2, { dueOn: "2026-12-12" }), mk(2, 3, { dueOn: "2026-12-13" })], 2);

  it("keeps the live order when only the colleague reordered, with the live dates", () => {
    const baseDraft = draftFromChain(base3);
    const mine = updateInDraft(baseDraft, baseDraft.steps[0]!.key, { title: "my wording" });
    const merged = rebaseOnLive(baseDraft, mine, swapped);
    expect(titles(merged.draft)).toEqual(["my wording", "step 3", "step 2"]);
    expect(merged.draft.steps.map((row) => row.dueOn)).toEqual(["2026-12-11", "2026-12-12", "2026-12-13"]);
    expect(merged.orderNotApplied).toBe(false);
  });

  it("applies the user's order when only the user reordered", () => {
    const baseDraft = draftFromChain(base3);
    const mine = moveInDraft(baseDraft, 0, 1);
    const live = chainOf([mk(1, 1), mk(2, 2), mk(3, 3), mk(4, 4)], 2);
    const merged = rebaseOnLive(baseDraft, mine, live);
    expect(titles(merged.draft)).toEqual(["step 2", "step 1", "step 3", "step 4"]);
    expect(merged.orderNotApplied).toBe(false);
  });

  it("keeps the live order and says so when both reordered differently", () => {
    const baseDraft = draftFromChain(base3);
    const mine = moveInDraft(baseDraft, 0, 1);
    const merged = rebaseOnLive(baseDraft, mine, swapped);
    expect(titles(merged.draft)).toEqual(["step 1", "step 3", "step 2"]);
    expect(merged.orderNotApplied).toBe(true);
    // The dates the user exchanged with the move are not applied either: they belong to an order that was not kept.
    expect(merged.draft.steps.map((row) => row.dueOn)).toEqual(["2026-12-11", "2026-12-12", "2026-12-13"]);
    expect(merged.conflicts.length).toBeGreaterThan(0);
  });

  it("is quiet when both reordered the same way", () => {
    const baseDraft = draftFromChain(base3);
    const mine = moveInDraft(baseDraft, 1, 1);
    const merged = rebaseOnLive(baseDraft, mine, swapped);
    expect(titles(merged.draft)).toEqual(["step 1", "step 3", "step 2"]);
    expect(merged.orderNotApplied).toBe(false);
  });

  it("inserts a step the user added after the live neighbour it followed in the draft", () => {
    const baseDraft = draftFromChain(base3);
    const mine = addToDraft(baseDraft, { title: "brand new", ownerPersonId: OWNERS[0]!, today: "2026-12-14" });
    const merged = rebaseOnLive(baseDraft, mine, swapped);
    expect(titles(merged.draft)).toEqual(["step 1", "step 3", "brand new", "step 2"]);
  });

  it("lists a reorder by the colleague as an order change and asks before saving the old order over it", () => {
    const baseDraft = draftFromChain(base3);
    const mine = updateInDraft(baseDraft, baseDraft.steps[0]!.key, { title: "my wording" });
    const diff = diffStale(baseDraft, mine, swapped);
    expect(diff.order).toEqual({ live: ["step 1", "step 3", "step 2"], mine: ["my wording", "step 2", "step 3"], byOther: true });
    expect(diff.destructive).toBe(true);
    expect(diff.needsConfirm).toBe(true);
  });

  it("lists the user's own reorder without calling it destructive", () => {
    const baseDraft = draftFromChain(base3);
    const diff = diffStale(baseDraft, moveInDraft(baseDraft, 0, 1), chainOf([mk(1, 1), mk(2, 2), mk(3, 3)], 2));
    expect(diff.order?.byOther).toBe(false);
    expect(diff.destructive).toBe(false);
  });

  it("lists a step that became done among what needs confirming", () => {
    const baseDraft = draftFromChain(base3);
    const live = chainOf([mk(1, 1), mk(2, 2, { status: "done", doneAt: "2026-12-14T09:00:00.000Z", doneBy: OWNERS[1] ?? null }), mk(3, 3)], 2);
    const diff = diffStale(baseDraft, baseDraft, live);
    expect(diff.nowDone).toHaveLength(1);
    expect(diff.needsConfirm).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Property test: seeded scenarios and the invariants of the merge.

function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Key = "title" | "ownerPersonId" | "dueOn" | "isDeadline";
const KEYS: Key[] = ["title", "ownerPersonId", "dueOn", "isDeadline"];
const FIELD_OF: Record<Key, string> = { title: "title", ownerPersonId: "owner", dueOn: "date", isDeadline: "deadline" };

function scenario(seed: number) {
  const rnd = random(seed);
  const int = (n: number) => Math.floor(rnd() * n);
  const n = 2 + int(5);
  const baseSteps = Array.from({ length: n }, (_, i) => mk(i + 1, i + 1, { ownerPersonId: OWNERS[i % 3]! }));
  const base = chainOf(baseSteps, 1);
  const baseDraft = draftFromChain(base);

  let draft: ChainDraft = baseDraft;
  let counter = 0;
  for (let op = int(5); op > 0; op -= 1) {
    counter += 1;
    const kind = int(4);
    const at = int(Math.max(1, draft.steps.length));
    const row = draft.steps[at];
    if (kind === 0 && row) {
      const key = KEYS[int(4)] as Key;
      const value = key === "title" ? `user ${counter}` : key === "ownerPersonId" ? OWNERS[int(3)]! : key === "dueOn" ? `2027-01-${String(10 + counter).padStart(2, "0")}` : !row.isDeadline;
      draft = updateInDraft(draft, row.key, { [key]: value } as Partial<DraftStep>);
    } else if (kind === 1 && row && draft.steps.length > 1) {
      draft = removeFromDraft(draft, row.key).draft;
    } else if (kind === 2 && draft.steps.length > 1) {
      const direction = int(2) === 0 ? -1 : 1;
      if (at + direction >= 0 && at + direction < draft.steps.length) draft = moveInDraft(draft, at, direction);
    } else if (kind === 3) {
      draft = addToDraft(draft, { title: `new ${counter}`, ownerPersonId: OWNERS[int(3)]!, today: "2026-12-14" });
    }
  }

  let live: Step[] = baseSteps.map((step) => ({ ...step }));
  for (let op = int(5); op > 0; op -= 1) {
    counter += 1;
    const kind = int(5);
    const open = live.filter((step) => step.status === "open").sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const target = open[int(Math.max(1, open.length))];
    if (kind === 0 && target) {
      const key = KEYS[int(4)] as Key;
      const value = key === "title" ? `colleague ${counter}` : key === "ownerPersonId" ? OWNERS[int(3)]! : key === "dueOn" ? `2028-02-${String(10 + counter).padStart(2, "0")}` : !target.isDeadline;
      live = live.map((step) => (step.id === target.id ? { ...step, [key]: value } : step));
    } else if (kind === 1 && target) {
      live = live.filter((step) => step.id !== target.id);
    } else if (kind === 2 && open.length > 1) {
      const i = Math.min(int(open.length - 1), open.length - 2);
      const a = open[i]!;
      const b = open[i + 1]!;
      live = live.map((step) => (step.id === a.id ? { ...step, position: b.position, dueOn: b.dueOn } : step.id === b.id ? { ...step, position: a.position, dueOn: a.dueOn } : step));
    } else if (kind === 3) {
      live = [...live, mk(100 + counter, Math.max(0, ...live.map((step) => step.position ?? 0)) + 1, { title: `added ${counter}` })];
    } else if (kind === 4 && target) {
      live = live.map((step) => (step.id === target.id ? { ...step, status: "done" as const, doneAt: "2026-12-14T09:00:00.000Z", doneBy: OWNERS[0] ?? null } : step));
    }
  }
  return { base, baseDraft, draft, liveChain: chainOf(live, 2) };
}

const idsOf = (steps: DraftStep[]) => steps.flatMap((step) => (step.id ? [step.id] : []));
const sameFields = (a: DraftStep, b: DraftStep) => KEYS.every((key) => a[key] === b[key]);

describe("the merge over seeded scenarios", () => {
  it("holds its invariants for 500 seeds", () => {
    for (let seed = 1; seed <= 500; seed += 1) {
      const { baseDraft, draft, liveChain } = scenario(seed);
      const merged = rebaseOnLive(baseDraft, draft, liveChain);
      const liveDraft = draftFromChain(liveChain);
      const liveById = new Map(liveDraft.steps.map((step) => [step.id as string, step]));
      const baseById = new Map(baseDraft.steps.map((step) => [step.id as string, step]));
      const draftById = new Map(draft.steps.flatMap((step) => (step.id ? [[step.id, step] as const] : [])));
      const mergedIds = idsOf(merged.draft.steps);
      const where = `seed ${seed}`;

      // (ii) nothing unknown to the server is sent; the only rows without an id are the user's new steps
      for (const id of mergedIds) expect(liveById.has(id), `${where}: unknown id`).toBe(true);
      expect(merged.draft.steps.filter((step) => !step.id).map((step) => step.title), where).toEqual(draft.steps.filter((step) => !step.id).map((step) => step.title));

      // (i) every live step is there unless the user removed it and nobody changed it since the user's base
      for (const [id, step] of liveById) {
        const base = baseById.get(id);
        const userRemoved = base !== undefined && !draftById.has(id);
        const untouched = base !== undefined && sameFields(base, step);
        if (!(userRemoved && untouched)) expect(mergedIds, `${where}: live step missing`).toContain(id);
      }

      // (iii) fields: a difference from the live step is a change the user made, and a user's change that was not
      // applied is reported as a conflict
      for (const row of merged.draft.steps) {
        const live = row.id ? liveById.get(row.id) : undefined;
        const mine = row.id ? draftById.get(row.id) : undefined;
        const base = row.id ? baseById.get(row.id) : undefined;
        if (!live) continue;
        for (const key of KEYS) {
          if (row[key] !== live[key]) {
            expect(mine && base && mine[key] !== base[key], `${where}: ${key} differs from live without a user change`).toBe(true);
          }
          if (mine && base && mine[key] !== base[key] && row[key] !== mine[key]) {
            const conflict = merged.conflicts.find((entry) => entry.id === row.id);
            expect(conflict?.fields.some((field) => field.field === FIELD_OF[key]), `${where}: unreported conflict on ${key}`).toBe(true);
          }
        }
      }

      // (iii) order
      const inAll = (id: string) => baseById.has(id) && draftById.has(id) && liveById.has(id);
      const rank = (ids: string[]) => ids.filter(inAll).join(",");
      const baseIds = idsOf(baseDraft.steps);
      const userReordered = rank(idsOf(draft.steps)) !== rank(baseIds);
      const colleagueReordered = rank(idsOf(liveDraft.steps)) !== rank(baseIds);
      const liveOrder = idsOf(liveDraft.steps).filter((id) => mergedIds.includes(id)).join(",");
      if (mergedIds.join(",") !== liveOrder) {
        expect(userReordered && !colleagueReordered, `${where}: order differs from live without a user reorder`).toBe(true);
      }
      if (userReordered && colleagueReordered && rank(idsOf(draft.steps)) !== rank(idsOf(liveDraft.steps))) {
        expect(merged.orderNotApplied, `${where}: order conflict not reported`).toBe(true);
      }

      // (iv) every step of the user's list that is not in the result is reported
      const reported = new Set([...merged.nowDone.map((entry) => entry.id), ...merged.gone.map((entry) => entry.id)]);
      for (const id of draftById.keys()) {
        if (!mergedIds.includes(id)) expect(reported.has(id), `${where}: dropped step not reported`).toBe(true);
      }
      // the diff and the PUT of the list as it is never carry an id the server does not know
      const sent = requestOf(withoutVanishedSteps(draft, liveChain)).steps.flatMap((step) => (step.id ? [step.id] : []));
      for (const id of sent) expect(liveById.has(id), `${where}: unknown id in the list as it is`).toBe(true);
    }
  });
});
