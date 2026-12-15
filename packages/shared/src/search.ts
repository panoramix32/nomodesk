// Lookup palette (SPEC §4.7, §5).
import { z } from "zod";
import { FIELD_LIMITS, Id, IsoDate, MatterStatus, StepSummary, freeText } from "./common.js";

/** `q` empty = the "recent" mode (recent clients, matters with steps due). Matched with `normalizeGreek`. */
export const LookupQuery = z.strictObject({
  q: freeText().max(FIELD_LIMITS.lookupQuery).default(""),
});
export type LookupQuery = z.input<typeof LookupQuery>;

export const LookupClient = z.object({
  id: Id,
  name: z.string(),
  shortName: z.string().nullable(),
  city: z.string().nullable(),
  activeMatterCount: z.number().int().min(0),
  archivedMatterCount: z.number().int().min(0),
  /**
   * The earliest dated open step among the client's active matters, by due date and then matter code; null without one
   * (SPEC §4.7, §5.4). Required, like every response field added since wave 2.
   */
  nextStep: StepSummary.nullable(),
});
export type LookupClient = z.infer<typeof LookupClient>;

export const LookupMatter = z.object({
  id: Id,
  code: z.string(),
  title: z.string(),
  status: MatterStatus,
  clientId: Id,
  clientName: z.string(),
  clientShortName: z.string().nullable(),
  categoryName: z.string(),
  openedOn: IsoDate,
  nextStep: StepSummary.nullable(),
});
export type LookupMatter = z.infer<typeof LookupMatter>;

export const LookupResponse = z.object({
  /** The Athens civil date of the business clock the answer was computed for (SPEC §5.3). */
  businessDate: IsoDate,
  /** `search` for a query; `recent` for an empty one. */
  mode: z.enum(["search", "recent"]),
  /** At most 5 (search) or 4 (recent). */
  clients: z.array(LookupClient),
  /** At most 6 (search, active before archived, newest opening first) or 4 (recent, steps overdue or due today). */
  matters: z.array(LookupMatter),
});
export type LookupResponse = z.infer<typeof LookupResponse>;
