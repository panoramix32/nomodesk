// How a step's due date reads on a row, relative to the business date the API answered with (never the browser clock).
import { formatDate, formatDateShort } from "@nomodesk/shared";

export type DueText =
  | { kind: "none" }
  | { kind: "overdue"; date: string }
  | { kind: "today" }
  | { kind: "tomorrow" }
  | { kind: "date"; date: string };

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** `today` is the civil date of the Today answer; without it only the plain date can be shown. */
export function describeDue(dueOn: string | null, today: string | undefined): DueText {
  if (!dueOn) return { kind: "none" };
  if (!today) return { kind: "date", date: formatDate(dueOn) };
  const diff = dayNumber(dueOn) - dayNumber(today);
  if (diff < 0) return { kind: "overdue", date: formatDateShort(dueOn) };
  if (diff === 0) return { kind: "today" };
  if (diff === 1) return { kind: "tomorrow" };
  return { kind: "date", date: formatDate(dueOn) };
}
