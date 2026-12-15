// What a failed write of Οικονομικά is, for the form: field errors to put on their fields, a refusal where nothing was
// written, or an outcome nobody knows (no answer, a server fault, an unreadable answer): the money row may exist, so the
// screen re-reads and shows it before the person is offered another attempt.
import { INVALID_RESPONSE_CODE, isApiError, type ApiError } from "@nomodesk/api-client";

export type FieldKey = "client" | "number" | "date" | "net" | "amount";

export type FieldCodes = Partial<Record<FieldKey, string>>;

export type WriteOutcome =
  | { kind: "unknown" }
  | { kind: "fields"; codes: FieldCodes }
  | { kind: "refused"; error: ApiError | null };

/** Request body paths of the two writes and the field each belongs to. */
export const INVOICE_PATHS: Record<string, FieldKey> = {
  clientId: "client",
  externalNumber: "number",
  issuedOn: "date",
  netCents: "net",
};
export const PAYMENT_PATHS: Record<string, FieldKey> = {
  receivedOn: "date",
  amountCents: "amount",
};

/** Codes of a whole answer that belong to one field although the API names no path. */
const CODE_FIELD: Record<string, FieldKey> = {
  "invoice.duplicate-number": "number",
  "payment.exceeds-balance": "amount",
};

/** True when the write may have been stored although the answer says otherwise or says nothing. */
export function isUnknownOutcome(error: unknown): boolean {
  if (!isApiError(error)) return false;
  return error.status === 0 || error.status >= 500 || error.status < 400 || error.code === INVALID_RESPONSE_CODE;
}

export function classifyWrite(error: unknown, paths: Record<string, FieldKey>): WriteOutcome {
  if (!isApiError(error)) return { kind: "refused", error: null };
  if (isUnknownOutcome(error)) return { kind: "unknown" };
  const whole = CODE_FIELD[error.code];
  if (whole && Object.values(paths).includes(whole)) return { kind: "fields", codes: { [whole]: error.code } };
  if (error.status === 400 && error.errors && error.errors.length > 0) {
    const codes: FieldCodes = {};
    for (const entry of error.errors) {
      const field = paths[entry.path];
      if (field && codes[field] === undefined) codes[field] = entry.code;
    }
    if (Object.keys(codes).length > 0) return { kind: "fields", codes };
  }
  return { kind: "refused", error };
}
