// Primitives, enumerations, field limits and small shared shapes of the contract (SPEC §3.1, §5, §5.2).
// Request schemas are `z.strictObject` (unknown keys are rejected); response schemas are `z.object`.
import { z } from "zod";
import { isIsoDate } from "./domain/dates.js";
import { freeTextCheck } from "./domain/text.js";

// ---------------------------------------------------------------------------------------------------------------------
// Enumerations (stable keys; Greek labels live in the web catalogue)
// ---------------------------------------------------------------------------------------------------------------------
export const EVENT_KINDS = [
  "note",
  "call",
  "meeting",
  "office_visit",
  "drafting",
  "opinion",
  "service",
  "document_received",
  "filing",
] as const;
export const CLIENT_TYPES = ["natural", "natural_joint", "legal", "foreign_legal"] as const;
export const PERSON_KINDS = ["user", "external"] as const;
export const MATTER_STATUSES = ["active", "archived"] as const;
export const STEP_STATUSES = ["open", "done"] as const;
export const DUE_SOURCES = ["template", "manual"] as const;
export const OFFSET_UNITS = ["days", "months"] as const;
export const OWNER_MODES = ["lead", "person"] as const;
export const EVENT_SOURCES = ["composer", "quick"] as const;
export const LINK_KINDS = ["dropbox", "email", "other"] as const;
export const INVOICE_STATUSES = ["unpaid", "partial", "paid"] as const;

export const EventKind = z.enum(EVENT_KINDS);
export type EventKind = z.infer<typeof EventKind>;
export const ClientType = z.enum(CLIENT_TYPES);
export type ClientType = z.infer<typeof ClientType>;
export const PersonKind = z.enum(PERSON_KINDS);
export type PersonKind = z.infer<typeof PersonKind>;
export const MatterStatus = z.enum(MATTER_STATUSES);
export type MatterStatus = z.infer<typeof MatterStatus>;
export const StepStatus = z.enum(STEP_STATUSES);
export type StepStatus = z.infer<typeof StepStatus>;
export const DueSource = z.enum(DUE_SOURCES);
export type DueSource = z.infer<typeof DueSource>;
export const OffsetUnit = z.enum(OFFSET_UNITS);
export type OffsetUnit = z.infer<typeof OffsetUnit>;
export const OwnerMode = z.enum(OWNER_MODES);
export type OwnerMode = z.infer<typeof OwnerMode>;
export const EventSource = z.enum(EVENT_SOURCES);
export type EventSource = z.infer<typeof EventSource>;
export const LinkKind = z.enum(LINK_KINDS);
export type LinkKind = z.infer<typeof LinkKind>;
export const InvoiceStatus = z.enum(INVOICE_STATUSES);
export type InvoiceStatus = z.infer<typeof InvoiceStatus>;

// ---------------------------------------------------------------------------------------------------------------------
// Field limits (SPEC §5.2). Forms use these for `maxLength`; the schemas below enforce them.
// ---------------------------------------------------------------------------------------------------------------------
export const FIELD_LIMITS = {
  eventNote: 10_000,
  matterTitle: 300,
  stepTitle: 300,
  stepHowNote: 1_000,
  clientName: 200,
  clientShortName: 60,
  counterparty: 300,
  contactName: 300,
  roleTitle: 300,
  personName: 200,
  initials: 4,
  office: 120,
  email: 254,
  phone: 60,
  city: 60,
  dropboxRef: 500,
  linkUrl: 2_048,
  linksPerEvent: 10,
  invoiceNumber: 40,
  invoiceNote: 1_000,
  categoryName: 120,
  templateName: 120,
  anchorLabel: 120,
  templateSteps: 30,
  templateAnchors: 5,
  chainSteps: 100,
  lookupQuery: 100,
  password: 128,
  passwordMin: 12,
  timelinePageDefault: 50,
  timelinePageMax: 100,
  auditPage: 100,
  calendarRangeDays: 62,
  minutesPerDay: 1_440,
} as const;

// ---------------------------------------------------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------------------------------------------------
/** Identifier: a UUID-shaped string (any version; seeds may use hand-written ids). */
export const Id = z.guid();
/** Civil date `YYYY-MM-DD` that exists in the calendar (31/02 is refused). */
export const IsoDate = z.string().refine(isIsoDate, { message: "date.invalid" });
/** Time of day `HH:mm`, 24-hour. */
export const IsoTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "time.invalid" });
/** Instant, ISO 8601 with offset (the API writes UTC `…Z`). */
export const Instant = z.iso.datetime({ offset: true });
/** Non-negative integer amount in cents (or cents per hour for rates). Response fields; requests use {@link storedCents}. */
export const Cents = z.number().int().min(0);

/** The largest amount a money column holds: amounts and rates are PostgreSQL `integer` columns. */
export const MAX_STORED_CENTS = 2_147_483_647;
/** The field code of an amount or rate that would not fit its integer column (also a gross amount that would not). */
export const AMOUNT_TOO_LARGE = "amount.too-large";

/**
 * A money amount or rate of a request, stored in an integer column: an integer from `min`, and above
 * {@link MAX_STORED_CENTS} one issue `amount.too-large` (message and `params.code`) at the field's path, so the API
 * answers 400 and never a 500 at insert.
 */
export const storedCents = (min = 0) =>
  z
    .number()
    .int()
    .min(min)
    .superRefine((value, ctx) => {
      if (value > MAX_STORED_CENTS) ctx.addIssue({ code: "custom", message: AMOUNT_TOO_LARGE, params: { code: AMOUNT_TOO_LARGE } });
    });
/** A non-negative stored amount or rate of a request (rates, default rates). */
export const StoredCents = storedCents(0);
/** Email address, at most 254 characters. */
export const Email = z.email({ message: "email.invalid" }).max(FIELD_LIMITS.email);

/** Kind of a free-text field (SPEC §5.2): only the event note, the step "Πώς" note and the invoice note are multi-line. */
export interface FreeTextOptions {
  multiline?: boolean;
}

/**
 * A free text of a request body or query (SPEC §5.2): no control character (tab and line breaks only when multi-line)
 * and no lone surrogate, judged on the text as sent by `textFault`; issues carry `control-character` or `encoding`.
 * Ids, dates, times, enumerations, email, ΑΦΜ, passwords and opaque tokens are judged by their own format instead.
 */
export const freeText = (options: FreeTextOptions = {}) =>
  z.string().superRefine(freeTextCheck({ multiline: options.multiline === true }));

/** Required trimmed free text of 1..max characters. */
export const requiredText = (max: number, options: FreeTextOptions = {}) => freeText(options).trim().min(1).max(max);
/** Optional trimmed free text of at most max characters; null clears the field. */
export const optionalText = (max: number, options: FreeTextOptions = {}) => freeText(options).trim().max(max).nullish();

/** Body of every 204 answer. */
export const EmptyResponse = z.null();
export type EmptyResponse = z.infer<typeof EmptyResponse>;
/** File download (`application/zip`, attachment bytes): the client receives a `Blob`. */
export const BinaryResponse = z.string().meta({ format: "binary" });
/** Plain text answer (the iCal feed). */
export const TextResponse = z.string();

// ---------------------------------------------------------------------------------------------------------------------
// Route parameters
// ---------------------------------------------------------------------------------------------------------------------
export const ClientIdParams = z.strictObject({ clientId: Id });
export const MatterIdParams = z.strictObject({ matterId: Id });
export const ChainParams = z.strictObject({ matterId: Id, chainId: Id });
export const EventIdParams = z.strictObject({ eventId: Id });
export const AttachmentIdParams = z.strictObject({ attachmentId: Id });
export const ActionIdParams = z.strictObject({ actionId: Id });
export const InvoiceIdParams = z.strictObject({ invoiceId: Id });
export const PaymentIdParams = z.strictObject({ paymentId: Id });
export const CategoryIdParams = z.strictObject({ categoryId: Id });
export const TemplateIdParams = z.strictObject({ templateId: Id });
export const PersonIdParams = z.strictObject({ personId: Id });

// ---------------------------------------------------------------------------------------------------------------------
// System
// ---------------------------------------------------------------------------------------------------------------------
export const HealthResponse = z.object({
  status: z.enum(["ok", "degraded"]),
  db: z.string(),
  version: z.string(),
  /** `ok`, `off` (STORAGE_DRIVER=off) or an error marker. */
  storage: z.string().optional(),
});
export type HealthResponse = z.infer<typeof HealthResponse>;

/** The only carrier of `demoMode` and `mailEnabled` (SPEC §6). */
export const PublicConfigResponse = z.object({
  demoMode: z.boolean(),
  mailEnabled: z.boolean(),
  version: z.string(),
});
export type PublicConfigResponse = z.infer<typeof PublicConfigResponse>;

/** `GET /business-date` (SPEC §5.4, ADR-27): the Athens civil date of the business clock (§2.5); not audited. */
export const BusinessDateResponse = z.object({
  businessDate: IsoDate,
});
export type BusinessDateResponse = z.infer<typeof BusinessDateResponse>;

// ---------------------------------------------------------------------------------------------------------------------
// Small read shapes used by several screens
// ---------------------------------------------------------------------------------------------------------------------
/** A person as shown next to an entry or a step. */
export const PersonRef = z.object({
  id: Id,
  fullName: z.string(),
  initials: z.string(),
  kind: PersonKind,
  active: z.boolean(),
});
export type PersonRef = z.infer<typeof PersonRef>;

/** A step with its matter and owner, for client cards, the register and the lookup. */
export const StepSummary = z.object({
  id: Id,
  matterId: Id,
  matterCode: z.string(),
  title: z.string(),
  dueOn: IsoDate.nullable(),
  isDeadline: z.boolean(),
  anchorLabel: z.string().nullable(),
  ownerPersonId: Id,
  ownerName: z.string(),
  ownerInitials: z.string(),
  /** Position of the step in its chain; null for a standalone step. */
  chainPosition: z.number().int().min(1).nullable(),
  /** Chain length (SPEC §4.11): the greater of the chain's step count and its highest position; null when standalone. */
  chainLength: z.number().int().min(1).nullable(),
});
export type StepSummary = z.infer<typeof StepSummary>;

/** A timeline entry with its matter, for client cards, "Καταγράφηκαν σήμερα" and the calendar agenda. */
export const EventSummary = z.object({
  id: Id,
  matterId: Id,
  matterCode: z.string(),
  clientId: Id,
  clientName: z.string(),
  clientShortName: z.string().nullable(),
  occurredOn: IsoDate,
  startTime: IsoTime.nullable(),
  endTime: IsoTime.nullable(),
  minutes: z.number().int().min(0),
  kind: EventKind,
  note: z.string(),
  billable: z.boolean(),
  source: EventSource,
  authorPersonId: Id,
  authorName: z.string(),
  authorInitials: z.string(),
  createdAt: Instant,
});
export type EventSummary = z.infer<typeof EventSummary>;
