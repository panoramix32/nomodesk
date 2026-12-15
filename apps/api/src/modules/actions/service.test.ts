import { describe, expect, it } from "vitest";
import { PROBLEM_CODES } from "@nomodesk/shared";
import { AppError } from "../../lib/problem.js";
import {
  assertOpenForTime,
  buildStepPatch,
  chainPositions,
  fieldError,
  isMinutesLimitViolation,
  mapQuickTimeError,
  planChainReplace,
  STEP_PROBLEMS,
  textOrNull,
  type ChainStepState,
  type ChainStepWish,
} from "./service.js";

describe("assertOpenForTime", () => {
  it("accepts an open step", () => {
    expect(() => assertOpenForTime({ status: "open" })).not.toThrow();
  });

  it("refuses a completed step with 409 action.done", () => {
    try {
      assertOpenForTime({ status: "done" });
      expect.unreachable("a done step takes no time");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ status: 409, code: PROBLEM_CODES.actionDone });
    }
  });
});

describe("mapQuickTimeError", () => {
  const violation = { code: "23514", constraint: "events_minutes_check" };

  it("recognises the day limit, also behind the wrapper Drizzle puts around driver errors", () => {
    expect(isMinutesLimitViolation(violation)).toBe(true);
    expect(isMinutesLimitViolation(Object.assign(new Error("Failed query"), { cause: violation }))).toBe(true);
  });

  it("turns the day limit into a 409 and leaves other errors alone", () => {
    expect(mapQuickTimeError(violation)).toMatchObject({ status: 409, code: PROBLEM_CODES.timeDayLimit });
    const other = Object.assign(new Error("x"), { code: "23514", constraint: "events_times_check" });
    expect(mapQuickTimeError(other)).toBe(other);
    const plain = new Error("boom");
    expect(mapQuickTimeError(plain)).toBe(plain);
  });
});

describe("buildStepPatch", () => {
  const current = { title: "Βήμα", howNote: null, ownerPersonId: "np", dueOn: "2026-12-20", isDeadline: false, dueSource: "template" as const };

  it("names the changed fields and marks a changed date manual", () => {
    expect(buildStepPatch(current, { dueOn: "2026-12-21", title: "Βήμα" })).toEqual({
      patch: { dueOn: "2026-12-21", dueSource: "manual" },
      fields: ["dueOn", "dueSource"],
    });
  });

  it("changes nothing for equal values and keeps a template date that is sent back unchanged", () => {
    expect(buildStepPatch(current, { title: " Βήμα ", dueOn: "2026-12-20", howNote: "", isDeadline: false, ownerPersonId: "np" })).toEqual({
      patch: {},
      fields: [],
    });
  });

  it("does not rename the source of a step that is already manual", () => {
    const manual = { ...current, dueSource: "manual" as const };
    expect(buildStepPatch(manual, { dueOn: null, ownerPersonId: "tl", isDeadline: true })).toEqual({
      patch: { dueOn: null, ownerPersonId: "tl", isDeadline: true },
      fields: ["ownerPersonId", "dueOn", "isDeadline"],
    });
  });
});

const stored = (id: string, position: number | null, status: "open" | "done" = "open", over: Partial<ChainStepState> = {}): ChainStepState => ({
  id,
  position,
  status,
  title: `Βήμα ${id}`,
  howNote: null,
  ownerPersonId: "np",
  dueOn: "2026-12-20",
  isDeadline: false,
  dueSource: "template",
  ...over,
});
const wish = (id: string | undefined, over: Partial<ChainStepWish> = {}): ChainStepWish => ({
  id,
  title: id ? `Βήμα ${id}` : "Νέο βήμα",
  ownerPersonId: "np",
  dueOn: "2026-12-20",
  isDeadline: false,
  ...over,
});

describe("chainPositions", () => {
  it("gives the open positions held before, lowest first, and continues after the highest position", () => {
    const chain = [stored("d1", 1, "done"), stored("d2", 2, "done"), stored("d3", 3, "done"), stored("a", 4), stored("b", 5), stored("c", 6)];
    expect(chainPositions(chain, 3)).toEqual([4, 5, 6]);
    expect(chainPositions(chain, 2)).toEqual([4, 5]);
    expect(chainPositions(chain, 5)).toEqual([4, 5, 6, 7, 8]);
    expect(chainPositions(chain, 0)).toEqual([]);
  });

  it("keeps a seeded chain that starts at 3 where it is and never takes a done step's position", () => {
    expect(chainPositions([stored("x", 3), stored("y", 4)], 3)).toEqual([3, 4, 5]);
    expect(chainPositions([stored("a", 4), stored("d", 5, "done"), stored("b", 6)], 3)).toEqual([4, 6, 7]);
  });

  it("starts a chain without open steps after its last done step, or at 1 when it is empty", () => {
    expect(chainPositions([stored("d", 1, "done")], 2)).toEqual([2, 3]);
    expect(chainPositions([], 2)).toEqual([1, 2]);
  });
});

describe("planChainReplace", () => {
  const chain = [stored("d1", 1, "done"), stored("a", 2), stored("b", 3), stored("c", 4)];

  it("reorders, removes and adds: kept steps take the open positions in the order sent, a moved date becomes manual", () => {
    const plan = planChainReplace(chain, [wish("c", { dueOn: "2026-12-28" }), wish("a"), wish(undefined, { ownerPersonId: "tl" })]);
    expect(plan.deletes).toEqual(["b"]);
    expect(plan.updates).toEqual([
      { id: "c", patch: { dueOn: "2026-12-28", dueSource: "manual", position: 2 } },
      { id: "a", patch: { position: 3 } },
    ]);
    expect(plan.inserts).toEqual([
      { position: 4, title: "Νέο βήμα", howNote: null, ownerPersonId: "tl", dueOn: "2026-12-20", isDeadline: false },
    ]);
    expect(plan.ownersToCheck).toEqual([{ index: 2, personId: "tl" }]);
  });

  it("removes every open step for an empty list and never touches a done one", () => {
    const plan = planChainReplace(chain, []);
    expect(plan).toEqual({ updates: [], inserts: [], deletes: ["a", "b", "c"], ownersToCheck: [] });
  });

  it("refuses a step of another chain or an unknown id with 400, a done step with 409 and a repeated id with 400", () => {
    const refusal = (list: ChainStepWish[]) => {
      try {
        planChainReplace(chain, list);
        return null;
      } catch (error) {
        return error as AppError;
      }
    };
    expect(refusal([wish("elsewhere")])).toMatchObject({ status: 400, code: PROBLEM_CODES.validation, extra: { errors: [{ path: "steps.0.id", code: STEP_PROBLEMS.stepUnknown }] } });
    expect(refusal([wish("a"), wish("d1")])).toMatchObject({ status: 409, code: STEP_PROBLEMS.stepDone });
    expect(refusal([wish("a"), wish("a")])).toMatchObject({ status: 400, extra: { errors: [{ path: "steps.1.id", code: STEP_PROBLEMS.stepDuplicate }] } });
  });

  it("checks the owner of a kept step only when it changes", () => {
    const plan = planChainReplace(chain, [wish("a", { ownerPersonId: "km" }), wish("b"), wish("c")]);
    expect(plan.ownersToCheck).toEqual([{ index: 0, personId: "km" }]);
  });
});

describe("textOrNull and fieldError", () => {
  it("stores blank text as null and trims the rest", () => {
    expect(textOrNull(undefined)).toBeNull();
    expect(textOrNull("  ")).toBeNull();
    expect(textOrNull(" Πώς ")).toBe("Πώς");
  });

  it("names one field in a 400", () => {
    expect(fieldError("ownerPersonId", "person.unknown")).toMatchObject({
      status: 400,
      code: PROBLEM_CODES.validation,
      extra: { errors: [{ path: "ownerPersonId", code: "person.unknown" }] },
    });
  });
});
