// Matters: register, next code, open, page, edit, archive, named dates (SPEC §4.4, §4.5, §4.6, §4.7, §5).
import { z } from "zod";
import { ChainSchema, StepSchema } from "./actions.js";
import {
  Cents,
  EventKind,
  FIELD_LIMITS,
  Id,
  Instant,
  IsoDate,
  MatterStatus,
  PersonRef,
  StepSummary,
  StoredCents,
  optionalText,
  requiredText,
} from "./common.js";
import { freeTextCheck } from "./domain/text.js";

const L = FIELD_LIMITS;

export const MatterSchema = z.object({
  id: Id,
  code: z.string(),
  year: z.number().int(),
  seq: z.number().int().min(1),
  clientId: Id,
  categoryId: Id,
  templateId: Id.nullable(),
  title: z.string(),
  status: MatterStatus,
  leadPersonId: Id,
  counterparty: z.string().nullable(),
  dropboxRef: z.string().nullable(),
  /** Rate override in cents per hour; null = the author's default rate applies. */
  rateCents: Cents.nullable(),
  openedOn: IsoDate,
  closedOn: IsoDate.nullable(),
  createdAt: Instant,
  updatedAt: Instant,
});
export type Matter = z.infer<typeof MatterSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// Register (Φάκελοι) — active matters only; also the source of the composer's matter picker
// ---------------------------------------------------------------------------------------------------------------------
export const RegisterQuery = z.strictObject({
  groupBy: z.enum(["client", "category"]).default("client"),
  categoryId: Id.optional(),
});
export type RegisterQuery = z.input<typeof RegisterQuery>;

export const RegisterLine = z.object({
  id: Id,
  code: z.string(),
  title: z.string(),
  clientId: Id,
  clientName: z.string(),
  clientShortName: z.string().nullable(),
  categoryId: Id,
  categoryName: z.string(),
  leadPersonId: Id,
  openedOn: IsoDate,
  /** Date of the latest entry ("Τελευταίο"). */
  lastEventOn: IsoDate.nullable(),
  /** Kind of that latest entry (the latest of its date by start time, then creation); null without entries. */
  lastEventKind: EventKind.nullable(),
  /** Full name and initials of the author of that latest entry; null without entries. */
  lastEventAuthorName: z.string().nullable(),
  lastEventAuthorInitials: z.string().nullable(),
  /** Earliest open dated step ("Επόμενο"). */
  nextStep: StepSummary.nullable(),
});
export type RegisterLine = z.infer<typeof RegisterLine>;

export const RegisterGroup = z.object({
  /** Client id or category id, by `groupBy`. */
  id: Id,
  name: z.string(),
  /** Client short name (client grouping) or category group name (category grouping). */
  subtitle: z.string().nullable(),
  /** Archived matters of the client ("+ 2 αρχειοθετημένοι φάκελοι"); 0 in category grouping. */
  archivedCount: z.number().int().min(0),
  matters: z.array(RegisterLine),
});
export type RegisterGroup = z.infer<typeof RegisterGroup>;

export const RegisterResponse = z.object({
  /** The Athens civil date of the business clock the answer was computed for (SPEC §5.3). */
  businessDate: IsoDate,
  /**
   * Open dated steps of the whole office on active matters due before and on the business date: the counts of Σήμερα
   * with scope `office`. Never filtered by category.
   */
  dueCounts: z.object({ overdue: z.number().int().min(0), today: z.number().int().min(0) }),
  groupBy: z.enum(["client", "category"]),
  categoryId: Id.nullable(),
  /**
   * In the order of SPEC §4.11: by client, groups with overdue work (oldest overdue first), then work due today, then
   * the rest, ties by name (Greek before Latin) and id; by category, the order of `categoryIndex`. Lines inside a group:
   * overdue (oldest first), due today, the rest, ties by matter code. The web renders this order as given.
   */
  groups: z.array(RegisterGroup),
  /** Closing line "Πελάτες χωρίς ενεργό φάκελο", in name order (Greek before Latin, then id). */
  clientsWithoutActiveMatter: z.array(z.object({ id: Id, name: z.string(), shortName: z.string().nullable() })),
  /** Index of categories with their active-matter counts (unfiltered). */
  categoryIndex: z.array(
    z.object({ categoryId: Id, name: z.string(), groupName: z.string(), count: z.number().int().min(0) }),
  ),
  /** Active matters over all categories ("Όλοι οι φάκελοι 13"). */
  totalActive: z.number().int().min(0),
});
export type RegisterResponse = z.infer<typeof RegisterResponse>;

// ---------------------------------------------------------------------------------------------------------------------
// Open a matter
// ---------------------------------------------------------------------------------------------------------------------
/** Preview of the next code; reserves nothing. */
export const NextCodeResponse = z.object({
  code: z.string(),
  year: z.number().int(),
  seq: z.number().int().min(1),
});
export type NextCodeResponse = z.infer<typeof NextCodeResponse>;

const checkLabel = freeTextCheck({ multiline: false });

/**
 * Named dates by label (the template anchor label); null = left empty. A label is a one-line free text (SPEC §5.2): a
 * fault is reported on the record itself, so the error path never carries the offending label.
 */
export const AnchorDatesInput = z
  .record(z.string().trim().min(1).max(L.anchorLabel), IsoDate.nullable())
  .superRefine((dates, ctx) => {
    for (const label of Object.keys(dates)) checkLabel(label, ctx);
  });

/**
 * New matter. The server instantiates the template's steps itself (`instantiateTemplate`) and never uses steps from
 * the client; the request carries no rate. The lead is always one of the matter's people. The schema is strict with
 * one declared exception (SPEC §4.4): a `steps` field is accepted and ignored. Every other unknown key is refused.
 */
export const OpenMatterRequest = z.strictObject({
  clientId: Id,
  categoryId: Id,
  templateId: Id.nullable().optional(),
  title: requiredText(L.matterTitle),
  leadPersonId: Id,
  /** Further people of the matter (users or external associates). */
  peopleIds: z.array(Id).max(50).optional(),
  counterparty: optionalText(L.counterparty),
  dropboxRef: optionalText(L.dropboxRef),
  anchorDates: AnchorDatesInput.optional(),
  /** Accepted and ignored (SPEC §4.4, the one exception to the strict schema). */
  steps: z.unknown().optional(),
});
export type OpenMatterRequest = z.input<typeof OpenMatterRequest>;

export const MatterOpenedResponse = z.object({
  matter: MatterSchema,
  /** The chain created from the template; null for a matter without template. */
  chain: ChainSchema.nullable(),
});
export type MatterOpenedResponse = z.infer<typeof MatterOpenedResponse>;

// ---------------------------------------------------------------------------------------------------------------------
// Matter page
// ---------------------------------------------------------------------------------------------------------------------
export const MatterPerson = PersonRef.extend({
  roleTitle: z.string().nullable(),
  isLead: z.boolean(),
});
export type MatterPerson = z.infer<typeof MatterPerson>;

export const MatterAnchorDate = z.object({
  label: z.string(),
  valueOn: IsoDate.nullable(),
});
export type MatterAnchorDate = z.infer<typeof MatterAnchorDate>;

export const MatterPageResponse = z.object({
  matter: MatterSchema.extend({
    categoryName: z.string(),
    templateName: z.string().nullable(),
  }),
  client: z.object({
    id: Id,
    name: z.string(),
    shortName: z.string().nullable(),
    dropboxRef: z.string().nullable(),
  }),
  people: z.array(MatterPerson),
  anchorDates: z.array(MatterAnchorDate),
  chains: z.array(ChainSchema),
  /** Steps outside any chain ("Μεμονωμένα βήματα"), open first, then done. */
  standaloneSteps: z.array(StepSchema),
  time: z.object({
    billableMinutes: z.number().int().min(0),
    nonBillableMinutes: z.number().int().min(0),
    billableAmountCents: Cents,
    eventCount: z.number().int().min(0),
  }),
});
export type MatterPageResponse = z.infer<typeof MatterPageResponse>;

/** Only the fields sent are changed. `rateCents` is admin-only (403 otherwise). */
export const UpdateMatterRequest = z.strictObject({
  title: requiredText(L.matterTitle).optional(),
  categoryId: Id.optional(),
  leadPersonId: Id.optional(),
  /** Replaces the people of the matter (the lead is always kept). */
  peopleIds: z.array(Id).max(50).optional(),
  counterparty: optionalText(L.counterparty),
  dropboxRef: optionalText(L.dropboxRef),
  rateCents: StoredCents.nullable().optional(),
});
export type UpdateMatterRequest = z.input<typeof UpdateMatterRequest>;

/** Sets or corrects named dates; open template-sourced steps anchored to them are recomputed. */
export const SetAnchorDatesRequest = z.strictObject({
  anchorDates: AnchorDatesInput,
});
export type SetAnchorDatesRequest = z.input<typeof SetAnchorDatesRequest>;
