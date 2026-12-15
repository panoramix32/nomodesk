// What a failed write of the users section is, for the form or dialog:
//  - fields: codes to put on their fields (the duplicate e-mail, a rate too large, control characters, encoding);
//  - lastAdmin: 409 `people.last-admin`, explained in place (the office must keep one active administrator);
//  - refused: nothing was written, the catalogue text of the code is shown;
//  - unknown: no answer, a server fault or an unreadable answer: the write may have happened, so a create is never sent
//    again by the screen; the list is read first.
import { INVALID_RESPONSE_CODE, isApiError, type ApiError } from "@nomodesk/api-client";
import { PROBLEM_CODES } from "@nomodesk/shared";
import { FIELD_PATHS, type PersonField } from "./form";

export type FieldCodes = Partial<Record<PersonField, string>>;

export type UserWriteOutcome =
  | { kind: "fields"; codes: FieldCodes }
  | { kind: "lastAdmin" }
  | { kind: "refused"; error: ApiError | null }
  | { kind: "unknown" };

/** Codes of a whole answer that belong to one field although the API names no path. */
const CODE_FIELD: Record<string, PersonField> = {
  [PROBLEM_CODES.personDuplicateEmail]: "email",
};

export function isUnknownOutcome(error: unknown): boolean {
  if (!isApiError(error)) return false;
  return error.status === 0 || error.status >= 500 || error.status < 400 || error.code === INVALID_RESPONSE_CODE;
}

/** `fields` limits the field codes to the fields the form shows; anything else is a refusal with its own text. */
export function classifyUserWrite(error: unknown, fields: readonly PersonField[]): UserWriteOutcome {
  if (!isApiError(error)) return { kind: "refused", error: null };
  if (isUnknownOutcome(error)) return { kind: "unknown" };
  if (error.status === 409 && error.code === PROBLEM_CODES.peopleLastAdmin) return { kind: "lastAdmin" };
  const whole = CODE_FIELD[error.code];
  if (whole && fields.includes(whole)) return { kind: "fields", codes: { [whole]: error.code } };
  if (error.status === 400 && error.errors && error.errors.length > 0) {
    const codes: FieldCodes = {};
    for (const entry of error.errors) {
      const field = FIELD_PATHS[entry.path];
      if (field && fields.includes(field) && codes[field] === undefined) codes[field] = entry.code;
    }
    if (Object.keys(codes).length > 0) return { kind: "fields", codes };
  }
  return { kind: "refused", error };
}
