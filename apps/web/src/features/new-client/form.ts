// The values of the client form (new client and edit), their checks and the request bodies. The checks are the ones of
// the shared schema (what the API enforces), plus a refusal of control characters, which the API answers with 400.
import { CreateClientRequest, type Client, type ClientType, type CreateClientRequest as CreateBody, type UpdateClientRequest } from "@nomodesk/shared";

export interface ClientFormValues {
  name: string;
  type: ClientType;
  phone: string;
  email: string;
  city: string;
  taxId: string;
  contactName: string;
  dropboxRef: string;
}

export type TextField = Exclude<keyof ClientFormValues, "type">;

/** The fields in the order they are on the page: the first invalid one takes the focus. */
export const FIELD_ORDER: readonly TextField[] = ["name", "phone", "email", "city", "taxId", "contactName", "dropboxRef"];

export const EMPTY_VALUES: ClientFormValues = {
  name: "",
  type: "natural",
  phone: "",
  email: "",
  city: "",
  taxId: "",
  contactName: "",
  dropboxRef: "",
};

/** Where the proposed Dropbox folder lives (the office's convention: one folder per client under this one). */
export const DROPBOX_ROOT = "Πελάτες/";

const FORBIDDEN = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u;
const NAME_MAX = 200;

/** One line: control characters and line breaks are dropped, runs of spaces become one. */
export function cleanLine(value: string): string {
  return value.replace(/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim();
}

/** The name as it is sent: one line, single spaces. */
export function cleanName(value: string): string {
  return cleanLine(value);
}

/** ΑΦΜ as it is sent: the spaces typed between digits are dropped. */
export function cleanTaxId(value: string): string {
  return value.replace(/\s/g, "");
}

/** The name typed in the address (`/clients/new?name=`) as the field starts with it. */
export function nameFromQuery(value: string | undefined): string {
  return typeof value === "string" ? cleanName(value).slice(0, NAME_MAX) : "";
}

function textOf(values: ClientFormValues, field: TextField): string {
  return field === "name" ? cleanName(values.name) : field === "taxId" ? cleanTaxId(values.taxId) : values[field].trim();
}

/** The request body of a new client: only what was filled in is sent (an empty field is absent, not an empty string). */
export function toCreateBody(values: ClientFormValues): CreateBody {
  const body: CreateBody = { name: cleanName(values.name), type: values.type };
  for (const field of FIELD_ORDER) {
    if (field === "name") continue;
    const text = textOf(values, field);
    if (text !== "") body[field] = text;
  }
  return body;
}

/** The fields that would be refused, by the shared schema or because they hold a control character. */
export function invalidFields(values: ClientFormValues): TextField[] {
  const bad = new Set<TextField>();
  for (const field of FIELD_ORDER) {
    if (FORBIDDEN.test(values[field])) bad.add(field);
  }
  const parsed = CreateClientRequest.safeParse(toCreateBody(values));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = issue.path[0];
      if (typeof field === "string" && (FIELD_ORDER as readonly string[]).includes(field)) bad.add(field as TextField);
    }
  }
  return FIELD_ORDER.filter((field) => bad.has(field));
}

/** The values a client starts the edit form with. */
export function valuesOf(client: Client): ClientFormValues {
  return {
    name: client.name,
    type: client.type,
    phone: client.phone ?? "",
    email: client.email ?? "",
    city: client.city ?? "",
    taxId: client.taxId ?? "",
    contactName: client.contactName ?? "",
    dropboxRef: client.dropboxRef ?? "",
  };
}

/** The edit request: only what changed; an emptied optional field is `null`. `null` when nothing changed. */
export function toUpdateBody(values: ClientFormValues, original: Client): UpdateClientRequest | null {
  const body: UpdateClientRequest = {};
  const name = cleanName(values.name);
  if (name !== original.name) body.name = name;
  if (values.type !== original.type) body.type = values.type;
  for (const field of FIELD_ORDER) {
    if (field === "name") continue;
    const next = textOf(values, field);
    if (next !== (original[field] ?? "")) body[field] = next === "" ? null : next;
  }
  return Object.keys(body).length > 0 ? body : null;
}

function initialOf(word: string): string {
  const first = word.normalize("NFD").replace(/[̀-ͯ]/g, "").charAt(0);
  return first.toLocaleUpperCase("el");
}

/**
 * The Dropbox folder proposed from the name: "Surname I" for a person written as "First name Surname", the first word
 * for a company. Empty when there is no name yet.
 */
export function suggestDropboxRef(name: string, type: ClientType): string {
  const words = cleanName(name).split(" ").filter(Boolean);
  const first = words[0];
  const last = words[words.length - 1];
  if (first === undefined || last === undefined) return "";
  if (type === "natural" && words.length >= 2) return `${DROPBOX_ROOT}${last} ${initialOf(first)}`;
  return `${DROPBOX_ROOT}${first}`;
}
