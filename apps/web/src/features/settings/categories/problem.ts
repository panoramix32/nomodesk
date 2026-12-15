// What a failed category write is, for the form: fields to mark, a refusal (nothing was written), or an outcome nobody
// knows (no answer or a server fault: the category may exist already, so a create is never repeated by itself).
import { INVALID_RESPONSE_CODE, isApiError, type ApiError } from "@nomodesk/api-client";
import { PROBLEM_CODES } from "@nomodesk/shared";
import { FIELD_ORDER, type CategoryField } from "./form";

export type WriteOutcome =
  | { kind: "fields"; fields: CategoryField[]; duplicate: boolean }
  | { kind: "refused"; error: ApiError | null }
  | { kind: "unknown" };

export function classifyWriteError(error: unknown): WriteOutcome {
  if (!isApiError(error)) return { kind: "refused", error: null };
  if (error.status === 0 || error.status >= 500 || error.status < 400 || error.code === INVALID_RESPONSE_CODE) {
    return { kind: "unknown" };
  }
  if (error.status === 409 && error.code === PROBLEM_CODES.categoryDuplicateName) {
    return { kind: "fields", fields: ["name"], duplicate: true };
  }
  if (error.status === 400 && error.errors && error.errors.length > 0) {
    const named = FIELD_ORDER.filter((field) => error.errors?.some((entry) => entry.path === field));
    if (named.length > 0) return { kind: "fields", fields: named, duplicate: false };
  }
  return { kind: "refused", error };
}
