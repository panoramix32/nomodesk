// How a step's due date is spoken in lists: overdue, today, tomorrow, or the date itself.
import { diffDays } from "@nomodesk/shared";

export type DueKind = "late" | "today" | "tomorrow" | "later";

/** `today` is the business date (Athens civil date), never the browser's local date. */
export function dueKind(dueOn: string, today: string): DueKind {
  const days = diffDays(today, dueOn);
  if (days < 0) return "late";
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return "later";
}
