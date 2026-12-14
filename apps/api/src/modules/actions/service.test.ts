import { describe, expect, it } from "vitest";
import { AppError } from "../../lib/problem.js";
import { ACTION_PROBLEMS, assertOpenForTime, isMinutesLimitViolation, mapQuickTimeError } from "./service.js";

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
      expect(error).toMatchObject({ status: 409, code: ACTION_PROBLEMS.done });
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
    expect(mapQuickTimeError(violation)).toMatchObject({ status: 409, code: ACTION_PROBLEMS.dayLimit });
    const other = Object.assign(new Error("x"), { code: "23514", constraint: "events_times_check" });
    expect(mapQuickTimeError(other)).toBe(other);
    const plain = new Error("boom");
    expect(mapQuickTimeError(plain)).toBe(plain);
  });
});
