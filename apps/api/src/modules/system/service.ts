// The business date, framework-free (SPEC §2.5, ADR-27): the Europe/Athens civil date of the business clock, the same
// clock `GET /today` and every write read (`app.clock`, pinned by `FIXED_NOW` in demo and tests). Never the system time
// of the browser, never SQL `now()`.
import type { BusinessDateResponse } from "@nomodesk/shared";
import type { Clock } from "../../lib/clock.js";

/** The answer of `GET /business-date`: the clock's Athens date, read once. */
export function businessDateAnswer(clock: Pick<Clock, "today">): BusinessDateResponse {
  return { businessDate: clock.today() };
}
