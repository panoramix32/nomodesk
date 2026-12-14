// The business clock (SPEC §2.5, ADR-15): the civil date in Europe/Athens for Σήμερα, the seed, matter codes, calendar
// and finance months. FIXED_NOW pins it for tests and e2e (refused in production by config/env.ts). Session, token and
// rate-limit expiry use the system time and audit retention uses the database's now(): never read them from here.
import { todayInAthens } from "@nomodesk/shared";

export interface Clock {
  /** The business instant. */
  now(): Date;
  /** The civil date `YYYY-MM-DD` in Europe/Athens at `now()`. */
  today(): string;
}

/** A clock pinned to an ISO instant (with offset), or the system time when `fixedNow` is undefined. */
export function createClock(fixedNow?: string): Clock {
  if (fixedNow === undefined) {
    return { now: () => new Date(), today: () => todayInAthens(new Date()) };
  }
  const pinned = new Date(fixedNow);
  if (Number.isNaN(pinned.getTime())) throw new RangeError("FIXED_NOW is not a valid ISO instant");
  const ms = pinned.getTime();
  return { now: () => new Date(ms), today: () => todayInAthens(new Date(ms)) };
}
