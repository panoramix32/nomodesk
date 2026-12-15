// Timeline entries (events) and their links (SPEC §4.3, §4.6, §5, §5.2).
import { z } from "zod";
import { CreateActionRequest, StepSchema } from "./actions.js";
import { AttachmentSchema } from "./attachments.js";
import {
  Cents,
  EventKind,
  EventSource,
  FIELD_LIMITS,
  Id,
  Instant,
  IsoDate,
  IsoTime,
  LinkKind,
  PersonKind,
  StoredCents,
  requiredText,
} from "./common.js";
import { EventLinkInput } from "./domain/links.js";
import { minutesBetween } from "./domain/money.js";

export { EventLinkInput, LinkUrl, inferLinkKind } from "./domain/links.js";

const L = FIELD_LIMITS;

export const EventLinkSchema = z.object({
  id: Id,
  url: z.string(),
  label: z.string().nullable(),
  kind: LinkKind,
});
export type EventLink = z.infer<typeof EventLinkSchema>;

export const TimelineEventSchema = z.object({
  id: Id,
  matterId: Id,
  occurredOn: IsoDate,
  startTime: IsoTime.nullable(),
  endTime: IsoTime.nullable(),
  minutes: z.number().int().min(0).max(L.minutesPerDay),
  kind: EventKind,
  note: z.string(),
  authorPersonId: Id,
  authorName: z.string(),
  authorInitials: z.string(),
  authorKind: PersonKind,
  billable: z.boolean(),
  /** Snapshot taken at creation (SPEC §4.3). */
  rateCents: Cents,
  /** round_half_up(minutes × rate / 60). */
  amountCents: Cents,
  source: EventSource,
  sourceActionId: Id.nullable(),
  createdBy: Id,
  createdAt: Instant,
  updatedAt: Instant,
  links: z.array(EventLinkSchema),
  attachments: z.array(AttachmentSchema),
});
export type TimelineEvent = z.infer<typeof TimelineEventSchema>;

export const TimelineQuery = z.strictObject({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce
    .number<number | string>()
    .int()
    .min(1)
    .max(L.timelinePageMax)
    .default(L.timelinePageDefault),
});
export type TimelineQuery = z.input<typeof TimelineQuery>;

/** Newest first (date, then start time); `nextCursor` null on the last page. */
export const TimelineResponse = z.object({
  events: z.array(TimelineEventSchema),
  nextCursor: z.string().nullable(),
});
export type TimelineResponse = z.infer<typeof TimelineResponse>;

/** The event note is one of the three multi-line free texts (SPEC §5.2). */
const note = requiredText(L.eventNote, { multiline: true });
const links = z.array(EventLinkInput).max(L.linksPerEvent);

interface TimeRange {
  startTime?: string | null;
  endTime?: string | null;
}

/** Both times or neither; the range is 1 to 1 440 minutes. Issues are reported on `endTime` / `startTime`. */
function checkTimeRange(value: TimeRange, ctx: z.RefinementCtx, partial: boolean): void {
  const hasStart = value.startTime != null;
  const hasEnd = value.endTime != null;
  if (partial && (value.startTime === undefined || value.endTime === undefined)) return;
  if (hasStart && !hasEnd) {
    ctx.addIssue({ code: "custom", path: ["endTime"], message: "time.end-required" });
    return;
  }
  if (!hasStart && hasEnd) {
    ctx.addIssue({ code: "custom", path: ["startTime"], message: "time.start-required" });
    return;
  }
  if (hasStart && hasEnd && IsoTime.safeParse(value.startTime).success && IsoTime.safeParse(value.endTime).success) {
    if (minutesBetween(value.startTime as string, value.endTime as string) < 1) {
      ctx.addIssue({ code: "custom", path: ["endTime"], message: "time.end-before-start" });
    }
  }
}

/**
 * The composer: one entry, its links, an optional next step and an optional "mark this step done", in one
 * transaction. No rate is accepted: it is a snapshot taken by the server (SPEC §4.3).
 */
export const CreateEventRequest = z
  .strictObject({
    occurredOn: IsoDate,
    startTime: IsoTime.nullish(),
    endTime: IsoTime.nullish(),
    kind: EventKind.default("note"),
    note,
    /** Default: the caller. An external associate must be one of the matter's people. */
    authorPersonId: Id.optional(),
    billable: z.boolean().default(true),
    links: links.optional(),
    nextStep: CreateActionRequest.nullish(),
    /** "Σήμανση του βήματος … ως ολοκληρωμένου". */
    completeActionId: Id.nullish(),
  })
  .superRefine((value, ctx) => checkTimeRange(value, ctx, false));
export type CreateEventRequest = z.input<typeof CreateEventRequest>;

export const EventCreatedResponse = z.object({
  event: TimelineEventSchema,
  nextStep: StepSchema.nullable(),
  completedStep: StepSchema.nullable(),
});
export type EventCreatedResponse = z.infer<typeof EventCreatedResponse>;

/**
 * Only the fields sent are changed; `links` replaces the list. `rateCents` is admin-only (403 otherwise). When only
 * one of the two times is sent, the server checks the range against the stored other time.
 */
export const UpdateEventRequest = z
  .strictObject({
    occurredOn: IsoDate.optional(),
    startTime: IsoTime.nullish(),
    endTime: IsoTime.nullish(),
    kind: EventKind.optional(),
    note: note.optional(),
    billable: z.boolean().optional(),
    rateCents: StoredCents.optional(),
    links: links.optional(),
  })
  .superRefine((value, ctx) => checkTimeRange(value, ctx, true));
export type UpdateEventRequest = z.input<typeof UpdateEventRequest>;
