// Civil-date arithmetic on `YYYY-MM-DD` strings (SPEC §4.4, §2.5, §10).
// Everything here is pure: no function reads the system clock. "Today" is always passed in (`todayInAthens(now)`).
// Dates are handled as UTC midnights internally so that no local time zone or DST change can shift a day.

import type { OffsetUnit } from "../common.js";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

export const BUSINESS_TIME_ZONE = "Europe/Athens";


interface CivilDate {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parseCivil(date: string): CivilDate | null {
  const match = ISO_DATE.exec(date);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

function requireCivil(date: string): CivilDate {
  const civil = parseCivil(date);
  if (!civil) throw new RangeError(`Not a valid civil date (YYYY-MM-DD): ${JSON.stringify(date)}`);
  return civil;
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

function formatCivil({ year, month, day }: CivilDate): string {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

function toUtcMs(date: string): number {
  const { year, month, day } = requireCivil(date);
  return Date.UTC(year, month - 1, day);
}

function fromUtcMs(ms: number): string {
  const d = new Date(ms);
  return formatCivil({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
}

/** True for a real calendar date written `YYYY-MM-DD` (31/02 is not one). */
export function isIsoDate(value: string): boolean {
  return parseCivil(value) !== null;
}

/** 0 = Sunday … 6 = Saturday, like `Date#getDay`. */
export function dayOfWeek(date: string): number {
  return new Date(toUtcMs(date)).getUTCDay();
}

export function addDays(date: string, days: number): string {
  if (!Number.isInteger(days)) throw new RangeError(`Day offset must be an integer: ${days}`);
  return fromUtcMs(toUtcMs(date) + days * DAY_MS);
}

/** Adds calendar months; a day that does not exist in the target month is clamped to its last day (31/08 + 6 → 28/02). */
export function addMonths(date: string, months: number): string {
  if (!Number.isInteger(months)) throw new RangeError(`Month offset must be an integer: ${months}`);
  const { year, month, day } = requireCivil(date);
  const index = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(index / 12);
  const targetMonth = index - targetYear * 12 + 1;
  return formatCivil({ year: targetYear, month: targetMonth, day: Math.min(day, daysInMonth(targetYear, targetMonth)) });
}

export function addOffset(base: string, value: number, unit: OffsetUnit): string {
  if (unit === "days") return addDays(base, value);
  if (unit === "months") return addMonths(base, value);
  throw new RangeError(`Unknown offset unit: ${String(unit)}`);
}

/** Saturday and Sunday move forward to Monday; every other day is returned unchanged. Holidays are not modelled. */
export function rollToWorkingDay(date: string): string {
  const weekday = dayOfWeek(date);
  if (weekday === 6) return addDays(date, 2);
  if (weekday === 0) return addDays(date, 1);
  return date;
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function diffDays(from: string, to: string): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS);
}

/** Lexical comparison is chronological for `YYYY-MM-DD`; returns -1, 0 or 1. */
export function compareDates(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const athensParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function partsInAthens(now: Date): Record<string, string> {
  if (Number.isNaN(now.getTime())) throw new RangeError("Invalid instant");
  const parts: Record<string, string> = {};
  for (const part of athensParts.formatToParts(now)) parts[part.type] = part.value;
  return parts;
}

/** The civil date in Europe/Athens at the given instant, whatever the process time zone. */
export function todayInAthens(now: Date): string {
  const p = partsInAthens(now);
  return `${p.year}-${p.month}-${p.day}`;
}

/** The wall-clock time `HH:mm` in Europe/Athens at the given instant. */
export function timeInAthens(now: Date): string {
  const p = partsInAthens(now);
  return `${p.hour}:${p.minute}`;
}

/** The year of a civil date (matter codes use the Athens year of the opening date, SPEC §4.5). */
export function yearOf(date: string): number {
  return requireCivil(date).year;
}
