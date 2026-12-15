// What the user and associate forms check before they ask the server, and the bodies they send. The server still decides
// (control characters, encoding, duplicates, the last-admin rule); these checks only spare a person a round trip.
import {
  FIELD_LIMITS,
  normalizeGreek,
  type InviteUserRequest,
  type Person,
  type SaveExternalRequest,
  type UpdateUserRequest,
  type User,
} from "@nomodesk/shared";
import { parseRate, rateToInput, type RateFault } from "./rate";

export type PersonField = "fullName" | "initials" | "email" | "roleTitle" | "office" | "rate";

/** Request body paths and the field each belongs to (the rate is sent as `defaultRateCents`). */
export const FIELD_PATHS: Record<string, PersonField> = {
  fullName: "fullName",
  initials: "initials",
  email: "email",
  roleTitle: "roleTitle",
  office: "office",
  defaultRateCents: "rate",
};

export const FIELD_ORDER: readonly PersonField[] = ["fullName", "initials", "email", "roleTitle", "office", "rate"];

/** A local fault: a key under `settingsUsers.errors` (text faults) or `settingsUsers.rate.errors` (rate faults). */
export type LocalFault =
  | { field: Exclude<PersonField, "rate">; key: "required" | "tooLong" | "emailFormat" }
  | { field: "rate"; key: RateFault };

export type Draft = Record<PersonField, string>;

export const EMPTY_DRAFT: Draft = { fullName: "", initials: "", email: "", roleTitle: "", office: "", rate: "" };

export const LIMITS: Record<Exclude<PersonField, "rate">, number> = {
  fullName: FIELD_LIMITS.personName,
  initials: FIELD_LIMITS.initials,
  email: FIELD_LIMITS.email,
  roleTitle: FIELD_LIMITS.roleTitle,
  office: FIELD_LIMITS.office,
};

export function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** The draft a person's edit form starts from. */
export function draftOf(person: Person): Draft {
  return {
    fullName: person.fullName,
    initials: person.initials,
    email: person.email ?? "",
    roleTitle: person.roleTitle ?? "",
    office: person.office ?? "",
    rate: rateToInput(person.defaultRateCents),
  };
}

function checkText(field: Exclude<PersonField, "rate">, value: string, required: boolean): LocalFault | null {
  const text = cleanText(value);
  if (text === "") return required ? { field, key: "required" } : null;
  if (text.length > LIMITS[field]) return { field, key: "tooLong" };
  if (field === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return { field, key: "emailFormat" };
  return null;
}

function checkRate(value: string): LocalFault | null {
  if (cleanText(value) === "") return null;
  const parsed = parseRate(value);
  return parsed.ok ? null : { field: "rate", key: parsed.fault };
}

/** Cents of the rate field; an empty field is no rate (0). Call after `checkDraft` found no fault. */
function rateCents(value: string): number {
  if (cleanText(value) === "") return 0;
  const parsed = parseRate(value);
  return parsed.ok ? parsed.cents : 0;
}

export type FormKind = "invite" | "edit" | "external";

/** Faults of the fields a form shows, in field order. */
export function checkDraft(kind: FormKind, draft: Draft): LocalFault[] {
  const faults: (LocalFault | null)[] = [
    checkText("fullName", draft.fullName, true),
    kind === "edit" ? checkText("initials", draft.initials, true) : checkText("initials", draft.initials, false),
    kind === "invite"
      ? checkText("email", draft.email, true)
      : kind === "external"
        ? checkText("email", draft.email, false)
        : null,
    checkText("roleTitle", draft.roleTitle, false),
    kind === "external" ? null : checkText("office", draft.office, false),
    kind === "external" ? null : checkRate(draft.rate),
  ];
  return faults.filter((fault): fault is LocalFault => fault !== null);
}

const optional = (value: string): string | null => {
  const text = cleanText(value);
  return text === "" ? null : text;
};

export function buildInvite(draft: Draft, isAdmin: boolean): InviteUserRequest {
  const initials = optional(draft.initials);
  return {
    fullName: cleanText(draft.fullName),
    ...(initials ? { initials } : {}),
    email: cleanText(draft.email),
    roleTitle: optional(draft.roleTitle),
    office: optional(draft.office),
    defaultRateCents: rateCents(draft.rate),
    isAdmin,
  };
}

/** Only what changed against the stored person, so a save never overwrites a field the person did not touch. */
export function buildUserPatch(stored: Person, draft: Draft): UpdateUserRequest {
  const patch: UpdateUserRequest = {};
  const fullName = cleanText(draft.fullName);
  if (fullName !== stored.fullName) patch.fullName = fullName;
  const initials = cleanText(draft.initials);
  if (initials !== stored.initials) patch.initials = initials;
  const roleTitle = optional(draft.roleTitle);
  if (roleTitle !== (stored.roleTitle ?? null)) patch.roleTitle = roleTitle;
  const office = optional(draft.office);
  if (office !== (stored.office ?? null)) patch.office = office;
  const cents = rateCents(draft.rate);
  if (cents !== stored.defaultRateCents) patch.defaultRateCents = cents;
  return patch;
}

export function buildExternal(draft: Draft): SaveExternalRequest {
  return {
    fullName: cleanText(draft.fullName),
    roleTitle: optional(draft.roleTitle),
    email: optional(draft.email),
  };
}

/** After an unanswered invitation: is a user with this address on the list now? Addresses compare without case. */
export function hasUserWithEmail(users: readonly User[], email: string): boolean {
  const wanted = cleanText(email).toLowerCase();
  return users.some((user) => (user.email ?? "").toLowerCase() === wanted);
}

/**
 * Associates with this name and role. An unanswered create compares the count before the request with the count after it:
 * a namesake who was already on the list is not taken for the new entry.
 */
export function countExternals(externals: readonly Person[], body: SaveExternalRequest): number {
  const name = normalizeGreek(body.fullName);
  const role = normalizeGreek(body.roleTitle ?? "");
  return externals.filter(
    (person) => normalizeGreek(person.fullName) === name && normalizeGreek(person.roleTitle ?? "") === role,
  ).length;
}

/** True when the person is the only active administrator: taking the flag or the account away would leave none. */
export function isLastActiveAdmin(users: readonly Person[], person: Person): boolean {
  if (!person.isAdmin || !person.active) return false;
  return users.filter((user) => user.kind === "user" && user.isAdmin && user.active).length < 2;
}

/** A value as one POSIX shell word: single quotes, an inner `'` written as `'\''` (an e-mail address may contain one). */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
