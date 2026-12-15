// Σήμερα, framework-free (SPEC §4.1, §5): the three windows of open dated steps of active matters and the logged-today
// panel. The repo returns every open step due up to `today + 4`; these functions split them by the business date the
// caller passes (the Athens civil date of the clock) and shape the answer.
import { addOffset, type TodayAction, type TodayResponse } from "@nomodesk/shared";
import { toEventSummary, toStep, type EventSummaryRow, type StepRow } from "../matters/service.js";

/** Last day of "Επόμενες 4 ημέρες": today + 4 (SPEC §4.1). */
export const UPCOMING_DAYS = 4;

export interface TodayStepRow extends StepRow {
  matterCode: string;
  matterTitle: string;
  clientId: string;
  clientName: string;
  clientShortName: string | null;
  ownerName: string;
  ownerInitials: string;
  /** Chain length of SPEC §4.11 (the greater of step count and highest position); null for a standalone step. */
  chainLength: number | null;
  /** Minutes the caller logged on this step today with one-click time. */
  loggedTodayMinutes: number;
}

export interface LoggedEventRow extends EventSummaryRow {
  clientName: string;
  clientShortName: string | null;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Due date, then matter code, then id: a stable order inside a window. */
export function compareTodayRows(a: TodayStepRow, b: TodayStepRow): number {
  return cmp(a.dueOn ?? "", b.dueOn ?? "") || cmp(a.matterCode, b.matterCode) || cmp(a.id, b.id);
}

export function toTodayAction(row: TodayStepRow): TodayAction {
  return {
    ...toStep(row),
    matterCode: row.matterCode,
    matterTitle: row.matterTitle,
    clientId: row.clientId,
    clientName: row.clientName,
    clientShortName: row.clientShortName,
    ownerName: row.ownerName,
    ownerInitials: row.ownerInitials,
    loggedTodayMinutes: row.loggedTodayMinutes,
    chainLength: row.chainLength,
  };
}

export interface TodayInput {
  today: string;
  scope: "office" | "me";
  steps: readonly TodayStepRow[];
  logged: readonly LoggedEventRow[];
  minutes: { mine: number; office: number };
}

export function buildToday(input: TodayInput): TodayResponse {
  const { today } = input;
  const lastUpcoming = addOffset(today, UPCOMING_DAYS, "days");
  const dated = input.steps.filter((s): s is TodayStepRow & { dueOn: string } => s.status === "open" && s.dueOn !== null);
  const window = (keep: (dueOn: string) => boolean): TodayAction[] =>
    dated.filter((s) => keep(s.dueOn)).sort(compareTodayRows).map(toTodayAction);
  return {
    date: today,
    scope: input.scope,
    overdue: window((d) => d < today),
    today: window((d) => d === today),
    upcoming: window((d) => d > today && d <= lastUpcoming),
    logged: {
      events: input.logged.map((row) => toEventSummary(row, { name: row.clientName, shortName: row.clientShortName })),
      myMinutes: input.minutes.mine,
      officeMinutes: input.minutes.office,
    },
  };
}

/** Rows shown on Σήμερα, for the audit count. */
export function todayStepCount(response: TodayResponse): number {
  return response.overdue.length + response.today.length + response.upcoming.length;
}
