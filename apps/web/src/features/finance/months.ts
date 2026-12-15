export type MonthKey = "m01" | "m02" | "m03" | "m04" | "m05" | "m06" | "m07" | "m08" | "m09" | "m10" | "m11" | "m12";

/** `2026-12` to the key of the month names in the catalogue (`m12`). */
export function monthKey(month: string): MonthKey {
  return `m${month.slice(5, 7)}` as MonthKey;
}
