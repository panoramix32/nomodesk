// Ημερολόγιο, framework-free (SPEC §4.1, §4.10, §5): one element per day of the requested range, each with the open
// steps due that day on active matters and the entries dated that day. The repo returns the rows of the whole range in
// two queries; these functions only bucket and order them, so they are unit-tested without a database.
import { addDays, diffDays, type CalendarDay, type CalendarResponse, type TodayAction } from "@nomodesk/shared";
import { toEventSummary } from "../matters/service.js";
import { compareTodayRows, toTodayAction, type LoggedEventRow, type TodayStepRow } from "../today/service.js";

/** Every civil date from `from` to `to`, both included, in order. The range was bounded by `CalendarQuery`. */
export function daysOf(from: string, to: string): string[] {
  const span = diffDays(from, to) + 1;
  if (span < 1) return [];
  return Array.from({ length: span }, (_, i) => addDays(from, i));
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Inside a day: timed entries by start time first, then untimed ones, then by creation time and id. */
export function compareCalendarEvents(a: LoggedEventRow, b: LoggedEventRow): number {
  if (a.startTime !== b.startTime) {
    if (a.startTime === null) return 1;
    if (b.startTime === null) return -1;
    return cmp(a.startTime, b.startTime);
  }
  return a.createdAt.getTime() - b.createdAt.getTime() || cmp(a.id, b.id);
}

export interface CalendarInput {
  from: string;
  to: string;
  steps: readonly TodayStepRow[];
  events: readonly LoggedEventRow[];
}

/**
 * The calendar answer. Rows outside the range, steps that are not open or carry no due date are dropped here as a second
 * net (the repo already filters them), so a day can never list something the criteria exclude.
 */
export function buildCalendar(input: CalendarInput): CalendarResponse {
  const days = daysOf(input.from, input.to);
  const stepsByDay = new Map<string, TodayStepRow[]>(days.map((d) => [d, []]));
  const eventsByDay = new Map<string, LoggedEventRow[]>(days.map((d) => [d, []]));
  for (const step of input.steps) {
    if (step.status !== "open" || step.dueOn === null) continue;
    stepsByDay.get(step.dueOn)?.push(step);
  }
  for (const event of input.events) eventsByDay.get(event.occurredOn)?.push(event);

  const toDay = (date: string): CalendarDay => ({
    date,
    steps: [...(stepsByDay.get(date) ?? [])].sort(compareTodayRows).map((s): TodayAction => toTodayAction(s)),
    events: [...(eventsByDay.get(date) ?? [])]
      .sort(compareCalendarEvents)
      // A month of entries: each note as an excerpt, as on the client card (the full text is on the matter timeline).
      .map((e) => toEventSummary(e, { name: e.clientName, shortName: e.clientShortName }, { noteExcerpt: true })),
  });
  return { from: input.from, to: input.to, days: days.map(toDay) };
}

/** Counts for the `view` audit row: how many steps and entries the answer shows (never what they say). */
export function calendarCounts(response: CalendarResponse): { stepCount: number; eventCount: number } {
  let stepCount = 0;
  let eventCount = 0;
  for (const day of response.days) {
    stepCount += day.steps.length;
    eventCount += day.events.length;
  }
  return { stepCount, eventCount };
}
