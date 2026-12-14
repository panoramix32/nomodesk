// Calendar (month and week) and the per-user iCal feed (SPEC §4.10, §5).
import { z } from "zod";
import { TodayActionSchema } from "./actions.js";
import { EventSummary, FIELD_LIMITS, Instant, IsoDate } from "./common.js";
import { diffDays } from "./domain/dates.js";

/** Inclusive range `from`..`to` of at most 62 days (a month view of six weeks fits). */
export const CalendarQuery = z
  .strictObject({
    from: IsoDate,
    to: IsoDate,
  })
  .superRefine((value, ctx) => {
    if (!IsoDate.safeParse(value.from).success || !IsoDate.safeParse(value.to).success) return;
    const span = diffDays(value.from, value.to) + 1;
    if (span < 1) ctx.addIssue({ code: "custom", path: ["to"], message: "range.end-before-start" });
    else if (span > FIELD_LIMITS.calendarRangeDays) ctx.addIssue({ code: "custom", path: ["to"], message: "range.too-long" });
  });
export type CalendarQuery = z.input<typeof CalendarQuery>;

export const CalendarDay = z.object({
  date: IsoDate,
  /** Open steps due that day on active matters. */
  steps: z.array(TodayActionSchema),
  /** Entries dated that day. */
  events: z.array(EventSummary),
});
export type CalendarDay = z.infer<typeof CalendarDay>;

/** One element per day of the range, in order. */
export const CalendarResponse = z.object({
  from: IsoDate,
  to: IsoDate,
  days: z.array(CalendarDay),
});
export type CalendarResponse = z.infer<typeof CalendarResponse>;

/** Never carries the token or the URL. */
export const CalendarFeedStatus = z.object({
  active: z.boolean(),
  createdAt: Instant.nullable(),
  lastUsedAt: Instant.nullable(),
});
export type CalendarFeedStatus = z.infer<typeof CalendarFeedStatus>;

/** The feed URL, shown once: `PUBLIC_API_URL/ical/<token>/nomodesk.ics`. */
export const CalendarFeedCreated = z.object({
  url: z.string(),
  createdAt: Instant,
});
export type CalendarFeedCreated = z.infer<typeof CalendarFeedCreated>;

/** The token is a plain string with no length or pattern rule: a malformed one answers 404 like an unknown one. */
export const CalendarFeedParams = z.strictObject({
  token: z.string(),
});
export type CalendarFeedParams = z.infer<typeof CalendarFeedParams>;

export const ICAL_CONTENT_TYPE = "text/calendar; charset=utf-8";
