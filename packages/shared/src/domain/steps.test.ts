import { describe, expect, it } from "vitest";
import { moveStep } from "./steps.js";

const ordinary = [
  { id: "a", position: 3, dueOn: "2026-12-21", isDeadline: false },
  { id: "b", position: 4, dueOn: "2026-12-28", isDeadline: false },
];

describe("step reordering", () => {
  it("exchanges positions and dates of two ordinary steps", () => {
    const moved = moveStep(ordinary, 1, -1);
    expect(moved).toEqual([
      { id: "b", position: 3, dueOn: "2026-12-21", isDeadline: false },
      { id: "a", position: 4, dueOn: "2026-12-28", isDeadline: false },
    ]);
  });

  it("keeps both dates when either step is a deadline", () => {
    const steps = [
      { id: "a", position: 2, dueOn: "2026-12-21", isDeadline: false },
      { id: "d", position: 3, dueOn: "2027-01-04", isDeadline: true },
    ];
    expect(moveStep(steps, 0, 1)).toEqual([
      { id: "d", position: 2, dueOn: "2027-01-04", isDeadline: true },
      { id: "a", position: 3, dueOn: "2026-12-21", isDeadline: false },
    ]);
    expect(moveStep(steps, 1, -1).map((s) => [s.id, s.position, s.dueOn])).toEqual([
      ["d", 2, "2027-01-04"],
      ["a", 3, "2026-12-21"],
    ]);
  });

  it("does not mutate its input and ignores moves past either end", () => {
    const snapshot = structuredClone(ordinary);
    moveStep(ordinary, 1, -1);
    expect(ordinary).toEqual(snapshot);
    expect(moveStep(ordinary, 0, -1)).toEqual(ordinary);
    expect(moveStep(ordinary, 1, 1)).toEqual(ordinary);
    expect(moveStep(ordinary, 5, 1)).toEqual(ordinary);
  });

  it("swaps undated ordinary steps without inventing dates", () => {
    const steps = [
      { position: 1, dueOn: null, isDeadline: false },
      { position: 2, dueOn: "2026-12-21", isDeadline: false },
    ];
    expect(moveStep(steps, 0, 1)).toEqual([
      { position: 1, dueOn: null, isDeadline: false },
      { position: 2, dueOn: "2026-12-21", isDeadline: false },
    ]);
  });
});
