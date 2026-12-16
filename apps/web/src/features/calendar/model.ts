// The calendar's date arithmetic: civil dates (`YYYY-MM-DD`) in the Athens business calendar, never the browser clock.
// Everything here is pure; the business date comes from the API and is passed in.
import { addDays, addMonths, dayOfWeek, diffDays } from "@nomodesk/shared";

/** The most days one `GET /calendar` may ask for (SPEC §5). A month view of six weeks is 42. */
export const MAX_RANGE_DAYS = 62;

export type CalendarView = "month" | "week";

/** The view named by `?view=`: `week` or `month`; a missing or unknown value means the month. */
export function viewFromParam(value: string | null | undefined): CalendarView {
  return value === "week" ? "week" : "month";
}

/** The address for a change of view: the path with `view` set and every other query parameter kept. */
export function viewHref(pathname: string, search: URLSearchParams | { toString(): string }, view: CalendarView): string {
  const params = new URLSearchParams(search.toString());
  params.set("view", view);
  return `${pathname}?${params.toString()}`;
}

export interface MonthModel {
  year: number;
  /** 1..12 */
  month: number;
  /** The Monday of the first visible week and the Sunday of the last one. */
  from: string;
  to: string;
  /** Complete Monday-to-Sunday weeks, 4 to 6 of them. */
  weeks: string[][];
}

/** Monday = 0 … Sunday = 6. */
export function weekdayIndex(date: string): number {
  return (dayOfWeek(date) + 6) % 7;
}

export const mondayOf = (date: string): string => addDays(date, -weekdayIndex(date));
export const sundayOf = (date: string): string => addDays(date, 6 - weekdayIndex(date));

export const monthKey = (date: string): string => date.slice(0, 7);
export const firstOfMonth = (date: string): string => `${monthKey(date)}-01`;

/** The weeks that show the month `date` is in, each from Monday to Sunday. */
export function buildMonth(date: string): MonthModel {
  const first = firstOfMonth(date);
  const nextFirst = addMonths(first, 1);
  const from = mondayOf(first);
  const to = sundayOf(addDays(nextFirst, -1));
  const weeks: string[][] = [];
  for (let start = from; start <= to; start = addDays(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, index) => addDays(start, index)));
  }
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), from, to, weeks };
}

/** The seven days from the business date, the week view's range. */
export function weekRange(businessDate: string): { from: string; to: string } {
  return { from: businessDate, to: addDays(businessDate, 6) };
}

export function rangeDays(from: string, to: string): number {
  return diffDays(from, to) + 1;
}

/** The day a key moves the selection to, or null when the key is not a calendar key. */
export function moveSelection(key: string, selected: string): string | null {
  switch (key) {
    case "ArrowLeft":
      return addDays(selected, -1);
    case "ArrowRight":
      return addDays(selected, 1);
    case "ArrowUp":
      return addDays(selected, -7);
    case "ArrowDown":
      return addDays(selected, 7);
    case "Home":
      return mondayOf(selected);
    case "End":
      return sundayOf(selected);
    case "PageUp":
      return addMonths(selected, -1);
    case "PageDown":
      return addMonths(selected, 1);
    default:
      return null;
  }
}

/** Keys of the catalogue's month and weekday names (`months.<n>`, `weekdaysShort.<n>`, `weekdaysRow.<n>`). */
export type MonthKey = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "10" | "11" | "12";
export type WeekdayKey = "0" | "1" | "2" | "3" | "4" | "5" | "6";
export const monthKeyOf = (month: number): MonthKey => String(month) as MonthKey;
export const weekdayKeyOf = (date: string): WeekdayKey => String(dayOfWeek(date)) as WeekdayKey;
/** Monday first, as the grid's columns run. */
export const WEEKDAY_KEYS: readonly WeekdayKey[] = ["1", "2", "3", "4", "5", "6", "0"];
