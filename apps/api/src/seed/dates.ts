// Date handling of the seed. Every seed date is stored as an offset from the prototype's "today" (2026-12-14) and written
// as `seed day + offset`, so the seed day always has the same content (SPEC §9). All arithmetic is on civil dates
// (UTC midnights), so a seed on 31 December or on a leap day shifts every date correctly.
import { addDays, diffDays, isIsoDate, timeInAthens, todayInAthens } from "@nomodesk/shared";

/** The reference day of the prototype data. */
export const PROTOTYPE_TODAY = "2026-12-14";

/** The date `protoDate` becomes when the seed runs on `today`. */
export function shiftDate(today: string, protoDate: string): string {
  if (!isIsoDate(today)) throw new RangeError(`not a calendar date: ${today}`);
  return addDays(today, diffDays(PROTOTYPE_TODAY, protoDate));
}

/** The instant of the Athens wall-clock time `time` (HH:mm) on the civil date `date`. */
export function athensInstant(date: string, time: string): Date {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  // Athens is UTC+2 in winter and UTC+3 in summer; the offset whose result reads back as the same wall time is the one.
  for (const offsetHours of [2, 3]) {
    const candidate = new Date(wallAsUtc - offsetHours * 3_600_000);
    if (todayInAthens(candidate) === date && timeInAthens(candidate) === time) return candidate;
  }
  // A wall time that does not exist (the hour skipped when summer time starts): the next hour.
  return new Date(wallAsUtc - 3 * 3_600_000);
}
