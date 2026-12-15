// Clients: list, card, create, edit, duplicate hint (SPEC §3, §4.7, §5, §5.2).
import { z } from "zod";
import {
  ClientType,
  EventSummary,
  FIELD_LIMITS,
  Id,
  Instant,
  IsoDate,
  MatterStatus,
  StepSummary,
  freeText,
  optionalText,
  requiredText,
} from "./common.js";

const L = FIELD_LIMITS;

/** ΑΦΜ: exactly 9 digits when present. */
export const TaxId = z.string().regex(/^\d{9}$/, { message: "tax-id.invalid" });
/** Year the client relationship started. */
export const ClientSinceYear = z.number().int().min(1900).max(2100);

export const ClientSchema = z.object({
  id: Id,
  name: z.string(),
  shortName: z.string().nullable(),
  type: ClientType,
  taxId: z.string().nullable(),
  city: z.string().nullable(),
  contactName: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  dropboxRef: z.string().nullable(),
  clientSince: z.number().int().nullable(),
  createdAt: Instant,
  updatedAt: Instant,
});
export type Client = z.infer<typeof ClientSchema>;

const clientFields = {
  name: requiredText(L.clientName),
  shortName: optionalText(L.clientShortName),
  type: ClientType,
  taxId: TaxId.nullish(),
  city: optionalText(L.city),
  contactName: optionalText(L.contactName),
  phone: optionalText(L.phone),
  email: z.email({ message: "email.invalid" }).max(L.email).nullish(),
  dropboxRef: optionalText(L.dropboxRef),
  clientSince: ClientSinceYear.nullish(),
};

export const CreateClientRequest = z.strictObject({
  ...clientFields,
  type: ClientType.default("natural"),
});
export type CreateClientRequest = z.input<typeof CreateClientRequest>;

/** Only the fields sent are changed; null clears an optional field. */
export const UpdateClientRequest = z.strictObject({
  name: clientFields.name.optional(),
  shortName: clientFields.shortName,
  type: ClientType.optional(),
  taxId: clientFields.taxId,
  city: clientFields.city,
  contactName: clientFields.contactName,
  phone: clientFields.phone,
  email: clientFields.email,
  dropboxRef: clientFields.dropboxRef,
  clientSince: clientFields.clientSince,
});
export type UpdateClientRequest = z.input<typeof UpdateClientRequest>;

export const ClientListItem = z.object({
  id: Id,
  name: z.string(),
  shortName: z.string().nullable(),
  type: ClientType,
  city: z.string().nullable(),
  activeMatterCount: z.number().int().min(0),
  archivedMatterCount: z.number().int().min(0),
});
export type ClientListItem = z.infer<typeof ClientListItem>;

/** Every client, by name (pickers for new matter and invoices). */
export const ClientListResponse = z.object({
  clients: z.array(ClientListItem),
});
export type ClientListResponse = z.infer<typeof ClientListResponse>;

export const ClientDuplicatesQuery = z.strictObject({
  name: freeText().max(L.clientName),
});
export type ClientDuplicatesQuery = z.infer<typeof ClientDuplicatesQuery>;

/** At most 3 possible duplicates (SPEC §4.7); empty below 4 normalised characters. Never blocks saving. */
export const ClientDuplicatesResponse = z.object({
  clients: z.array(
    z.object({
      id: Id,
      name: z.string(),
      shortName: z.string().nullable(),
      city: z.string().nullable(),
      matterCount: z.number().int().min(0),
    }),
  ),
});
export type ClientDuplicatesResponse = z.infer<typeof ClientDuplicatesResponse>;

/** One matter on a client card: a folder card when active, an archive-ledger row when archived. */
export const ClientMatterSummary = z.object({
  id: Id,
  code: z.string(),
  title: z.string(),
  status: MatterStatus,
  categoryId: Id,
  categoryName: z.string(),
  leadPersonId: Id,
  /** Full name of the lead, also when that person is inactive. */
  leadName: z.string(),
  openedOn: IsoDate,
  closedOn: IsoDate.nullable(),
  /** Latest entry of the matter; its `note` is an excerpt of at most NOTE_EXCERPT_MAX characters (`excerpt`). */
  lastEvent: EventSummary.nullable(),
  /** Earliest open dated step; null on an archived matter. */
  nextStep: StepSummary.nullable(),
});
export type ClientMatterSummary = z.infer<typeof ClientMatterSummary>;

export const ClientCardResponse = z.object({
  /** The Athens civil date of the business clock the answer was computed for (SPEC §5.3). */
  businessDate: IsoDate,
  client: ClientSchema,
  /**
   * Active matters (SPEC §4.11): overdue next step first (oldest due date first), then due today, then the rest; ties
   * by newest opening date, then code descending.
   */
  activeMatters: z.array(ClientMatterSummary),
  /** Archived matters, newest closing date first. */
  archivedMatters: z.array(ClientMatterSummary),
  /** Latest entry over all the client's matters; `note` is an excerpt, as on the folder cards. */
  lastEvent: EventSummary.nullable(),
  /** Earliest open dated step over the client's active matters. */
  nextStep: StepSummary.nullable(),
});
export type ClientCardResponse = z.infer<typeof ClientCardResponse>;
