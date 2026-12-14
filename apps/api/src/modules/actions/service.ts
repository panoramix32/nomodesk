// Rules of steps, framework-free (SPEC §4.1, §4.2, §4.6).
import { problem, type AppError } from "../../lib/problem.js";

/** Problem codes of this module that the shared contract does not list. */
export const ACTION_PROBLEMS = {
  /** One-click time on a completed step (SPEC §4.2: time is logged on an open step). */
  done: "action.done",
  /** A day's entries cannot exceed 1 440 minutes (SPEC §5.2): too many clicks on one step in one day. */
  dayLimit: "time.day-limit",
} as const;

/** Quick time is logged on an open step only: a completed one answers 409 `action.done`. */
export function assertOpenForTime(step: { status: string }): void {
  if (step.status !== "open") throw problem(409, ACTION_PROBLEMS.done);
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
  return isMinutesLimitViolation(error) ? (problem(409, ACTION_PROBLEMS.dayLimit) satisfies AppError) : error;
}
