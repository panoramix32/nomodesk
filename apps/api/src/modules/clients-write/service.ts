// Client writes, framework-free (SPEC §3, §4.7, §5.2): what a create or an edit stores, which fields it changed, and
// the possible-duplicate rule. No clock, no database; the route passes in the business year and the repo does the I/O.
import {
  DUPLICATE_MAX_RESULTS,
  FIELD_LIMITS,
  isPossibleDuplicate,
  normalizeGreek,
  sortByNameGreekFirst,
  type ClientDuplicatesResponse,
  type CreateClientRequest,
  type UpdateClientRequest,
} from "@nomodesk/shared";
import type { ClientFields } from "../clients/service.js";

type ClientType = ClientFields["type"];

/** Every column a create sets and an edit can change (names only; they are what the audit row lists). */
export const EDITABLE_FIELDS = [
  "name",
  "shortName",
  "type",
  "taxId",
  "city",
  "contactName",
  "phone",
  "email",
  "dropboxRef",
  "clientSince",
] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];

/** The writable columns of a client row. */
export type ClientValues = Pick<ClientFields, EditableField>;

/** A name as stored: trimmed, inner runs of white space collapsed to one space. */
export function tidyName(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

/** A short name as stored: inner runs of white space collapsed like a name; nothing is `null`. */
export function tidyShortName(value: string | null | undefined): string | null {
  return value ? tidyOptional(tidyName(value)) : null;
}

/** An optional text as stored: trimmed; nothing (empty, null, undefined) is `null`. */
export function tidyOptional(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

/** The first `max` characters of a text, cut between code points. */
function clip(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, max).join("");
}

/**
 * The short name derived from the full name when none is given (prototype `saveClient`): the last word for a natural
 * person (the surname), the first word otherwise (a company's distinctive word). A joint client, two natural persons
 * under one surname ("Χαράλαμπος και Ειρήνη Κουτσογιάννη"), is read like a natural person. At most 60 characters.
 */
export function deriveShortName(name: string, type: ClientType): string {
  const words = tidyName(name).split(" ");
  const word = (type === "natural" || type === "natural_joint" ? words[words.length - 1] : words[0]) ?? "";
  return clip(word, FIELD_LIMITS.clientShortName);
}

/** The columns a new client is stored with. `clientSince` is the business year unless the request says (or clears) it. */
export function buildNewClient(body: CreateClientRequest, businessYear: number): ClientValues & { nameSearch: string } {
  const name = tidyName(body.name);
  const type = body.type ?? "natural";
  return {
    name,
    nameSearch: normalizeGreek(name),
    shortName: tidyShortName(body.shortName) ?? deriveShortName(name, type),
    type,
    taxId: body.taxId ?? null,
    city: tidyOptional(body.city),
    contactName: tidyOptional(body.contactName),
    phone: tidyOptional(body.phone),
    email: body.email ?? null,
    dropboxRef: tidyOptional(body.dropboxRef),
    clientSince: body.clientSince === undefined ? businessYear : body.clientSince,
  };
}

/** The names of the fields a new client has a value for. */
export function filledFields(values: ClientValues): EditableField[] {
  return EDITABLE_FIELDS.filter((field) => values[field] !== null);
}

export interface ClientPatch {
  /** Column values to write; `nameSearch` follows every change of the name. */
  set: Partial<ClientValues> & { nameSearch?: string };
  /** Names of the fields whose stored value changes; empty = the request changes nothing. */
  fields: EditableField[];
}

/** What an edit changes: only the fields sent, and of those only the ones that differ from what is stored. */
export function buildPatch(current: ClientValues, body: UpdateClientRequest): ClientPatch {
  const wanted: Partial<ClientValues> = {};
  if (body.name !== undefined) wanted.name = tidyName(body.name);
  if (body.type !== undefined) wanted.type = body.type;
  if (body.shortName !== undefined) wanted.shortName = tidyShortName(body.shortName);
  if (body.taxId !== undefined) wanted.taxId = body.taxId;
  if (body.city !== undefined) wanted.city = tidyOptional(body.city);
  if (body.contactName !== undefined) wanted.contactName = tidyOptional(body.contactName);
  if (body.phone !== undefined) wanted.phone = tidyOptional(body.phone);
  if (body.email !== undefined) wanted.email = body.email;
  if (body.dropboxRef !== undefined) wanted.dropboxRef = tidyOptional(body.dropboxRef);
  if (body.clientSince !== undefined) wanted.clientSince = body.clientSince;

  const set: ClientPatch["set"] = {};
  const fields: EditableField[] = [];
  for (const field of EDITABLE_FIELDS) {
    if (!(field in wanted)) continue;
    if (wanted[field] === current[field]) continue;
    (set as Record<string, unknown>)[field] = wanted[field];
    fields.push(field);
  }
  // The search column is written through normalizeGreek on every change of the name, never anywhere else.
  if (set.name !== undefined) set.nameSearch = normalizeGreek(set.name);
  return { set, fields };
}

/** The most words of a query the hint looks at as word starts; the rest of a long query is still matched as a whole. */
export const MAX_QUERY_WORDS = 10;

/** The words of a normalised query that can start a word of a name: at least 4 characters, at most `MAX_QUERY_WORDS`. */
export function duplicateWords(normalisedQuery: string): string[] {
  return normalisedQuery
    .split(" ")
    .filter((word) => word.length >= 4)
    .slice(0, MAX_QUERY_WORDS);
}

export interface DuplicateCandidate {
  id: string;
  name: string;
  shortName: string | null;
  city: string | null;
  matterCount: number;
}

/** The hint of SPEC §4.7: the candidates the rule accepts, in name order, at most three. */
export function buildDuplicates(query: string, candidates: readonly DuplicateCandidate[]): ClientDuplicatesResponse {
  const hits = candidates.filter((c) => isPossibleDuplicate(query, c));
  return { clients: sortByNameGreekFirst(hits).slice(0, DUPLICATE_MAX_RESULTS) };
}
