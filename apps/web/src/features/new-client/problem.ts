// What a failed client write is, for the form: field errors to attach, a refusal where nothing was written, or an
// outcome nobody knows (no answer, or a server fault: the client may exist already).
import { INVALID_RESPONSE_CODE, isApiError, type ApiError } from "@nomodesk/api-client";
import { FIELD_ORDER, type TextField } from "./form";

export type WriteOutcome =
  | { kind: "fields"; fields: TextField[] }
  | { kind: "refused"; error: ApiError | null }
  | { kind: "unknown" };

export function classifyWriteError(error: unknown): WriteOutcome {
  if (!isApiError(error)) return { kind: "refused", error: null };
  // No answer, a server fault, or a success whose body could not be read (the api-client throws that one with the real
  // 2xx status): the server may have committed the write, so none of these is a refusal.
  if (error.status === 0 || error.status >= 500 || error.status < 400 || error.code === INVALID_RESPONSE_CODE) {
    return { kind: "unknown" };
  }
  if (error.status === 400 && error.errors && error.errors.length > 0) {
    const named = FIELD_ORDER.filter((field) => error.errors?.some((entry) => entry.path === field));
    if (named.length > 0) return { kind: "fields", fields: named };
  }
  return { kind: "refused", error };
}
