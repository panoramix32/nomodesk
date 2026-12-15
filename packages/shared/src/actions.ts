// Steps (actions), chains, Σήμερα and one-click time (SPEC §4.1, §4.2, §4.4, §5).
import { z } from "zod";
import {
  DueSource,
  EventSummary,
  FIELD_LIMITS,
  Id,
  Instant,
  IsoDate,
  OffsetUnit,
  StepStatus,
  optionalText,
  requiredText,
} from "./common.js";

const L = FIELD_LIMITS;

export const StepSchema = z.object({
  id: Id,
  matterId: Id,
  /** Null for a standalone step. */
  chainId: Id.nullable(),
  /** 1-based position in the chain; null for a standalone step. */
  position: z.number().int().min(1).nullable(),
  title: z.string(),
  howNote: z.string().nullable(),
  ownerPersonId: Id,
  /** Null when the step hangs on a named date that is still empty. */
  dueOn: IsoDate.nullable(),
  isDeadline: z.boolean(),
  dueSource: DueSource,
  anchorLabel: z.string().nullable(),
  offsetValue: z.number().int().min(0).nullable(),
  offsetUnit: OffsetUnit.nullable(),
  status: StepStatus,
  doneAt: Instant.nullable(),
  doneBy: Id.nullable(),
  createdAt: Instant,
  updatedAt: Instant,
});
export type Step = z.infer<typeof StepSchema>;

export const ChainSchema = z.object({
  id: Id,
  matterId: Id,
  name: z.string(),
  templateId: Id.nullable(),
  /** Optimistic lock: `PUT …/steps` must send the version it read. */
  version: z.number().int().min(0),
  /** Done and open steps in position order. */
  steps: z.array(StepSchema),
});
export type Chain = z.infer<typeof ChainSchema>;

const stepTitle = requiredText(L.stepTitle);
/** The step "Πώς" note is one of the three multi-line free texts (SPEC §5.2). */
const stepHowNote = optionalText(L.stepHowNote, { multiline: true });

/** A standalone step on a matter (also the composer's optional next step). */
export const CreateActionRequest = z.strictObject({
  title: stepTitle,
  howNote: stepHowNote,
  ownerPersonId: Id,
  dueOn: IsoDate.nullable(),
  isDeadline: z.boolean().default(false),
});
export type CreateActionRequest = z.input<typeof CreateActionRequest>;

/** Only the fields sent are changed. A changed due date marks the step `manual`. */
export const UpdateActionRequest = z.strictObject({
  title: stepTitle.optional(),
  howNote: stepHowNote,
  ownerPersonId: Id.optional(),
  dueOn: IsoDate.nullable().optional(),
  isDeadline: z.boolean().optional(),
});
export type UpdateActionRequest = z.input<typeof UpdateActionRequest>;

/** One open step of the edited chain; `id` absent = a new step. Order in the list = new positions. */
export const ChainStepInput = z.strictObject({
  id: Id.optional(),
  title: stepTitle,
  howNote: stepHowNote,
  ownerPersonId: Id,
  dueOn: IsoDate.nullable(),
  isDeadline: z.boolean(),
});
export type ChainStepInput = z.input<typeof ChainStepInput>;

/**
 * "Τέλος επεξεργασίας": the whole list of open steps of one chain. Done steps are not sent and keep their positions;
 * open steps omitted from the list are removed. A stale `version` answers 409 `chain.stale`.
 */
export const ReplaceChainStepsRequest = z.strictObject({
  version: z.number().int().min(0),
  steps: z.array(ChainStepInput).max(L.chainSteps),
});
export type ReplaceChainStepsRequest = z.input<typeof ReplaceChainStepsRequest>;

export const TodayQuery = z.strictObject({
  scope: z.enum(["office", "me"]).default("office"),
});
export type TodayQuery = z.input<typeof TodayQuery>;

/** A step row on Σήμερα and in the calendar agenda. */
export const TodayActionSchema = StepSchema.extend({
  matterCode: z.string(),
  matterTitle: z.string(),
  clientId: Id,
  clientName: z.string(),
  clientShortName: z.string().nullable(),
  ownerName: z.string(),
  ownerInitials: z.string(),
  /** Minutes the caller logged on this step today with +15′/+30′ ("καταγράφηκαν N′ σήμερα"). */
  loggedTodayMinutes: z.number().int().min(0),
  /** Chain length (SPEC §4.11, "βήμα N από M" with N = `position`); null for a standalone step. */
  chainLength: z.number().int().min(1).nullable(),
});
export type TodayAction = z.infer<typeof TodayActionSchema>;

export const TodayResponse = z.object({
  /** The Athens civil date the answer was computed for. */
  date: IsoDate,
  scope: z.enum(["office", "me"]),
  /** due < today, oldest first. */
  overdue: z.array(TodayActionSchema),
  /** due = today. */
  today: z.array(TodayActionSchema),
  /** today < due ≤ today + 4, by date. */
  upcoming: z.array(TodayActionSchema),
  /** "Καταγράφηκαν σήμερα": entries dated today (scope-filtered), newest first, with the two totals. */
  logged: z.object({
    events: z.array(EventSummary),
    myMinutes: z.number().int().min(0),
    officeMinutes: z.number().int().min(0),
  }),
});
export type TodayResponse = z.infer<typeof TodayResponse>;

export const QuickTimeRequest = z.strictObject({
  minutes: z.union([z.literal(15), z.literal(30)]),
});
export type QuickTimeRequest = z.infer<typeof QuickTimeRequest>;

/** The single quick event of this step, author and day, after adding the minutes. */
export const QuickTimeResponse = z.object({
  eventId: Id,
  actionId: Id,
  matterId: Id,
  matterCode: z.string(),
  occurredOn: IsoDate,
  /** Minutes now on the quick event (equals the step's "καταγράφηκαν N′ σήμερα"). */
  minutes: z.number().int().min(0),
  /** The caller's minutes over all entries dated today, and the office's. */
  myMinutesToday: z.number().int().min(0),
  officeMinutesToday: z.number().int().min(0),
});
export type QuickTimeResponse = z.infer<typeof QuickTimeResponse>;
