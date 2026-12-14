// Maps a failed request to what the screen may show: a catalogue key for the problem code and the request id.
// The text of an exception or of a problem `title`/`detail` is never shown to the user (it can carry internals).
import { isApiError } from "@nomodesk/api-client";

/** `matter.archived` -> `matter_archived`: next-intl keys cannot contain dots, and the catalogue avoids dashes. */
export function problemKey(code: string): string {
  return code.replace(/[.-]/g, "_");
}

export interface ProblemView {
  /** Key under `errors.codes`, or null when the failure carries no known code (the screen shows the generic text). */
  codeKey: string | null;
  requestId: string;
  status: number;
}

export function describeProblem(error: unknown): ProblemView {
  if (isApiError(error)) {
    return { codeKey: problemKey(error.code), requestId: error.requestId, status: error.status };
  }
  const requestId = (error as { requestId?: unknown } | null)?.requestId;
  return { codeKey: null, requestId: typeof requestId === "string" ? requestId : "", status: 0 };
}

export function isUnauthenticated(error: unknown): boolean {
  return isApiError(error) && error.status === 401;
}
