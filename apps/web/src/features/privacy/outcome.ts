// What a failed request means for the client deletion and the exports. A deletion that got no answer, or a 5xx, may
// have happened on the server: it is never sent again on its own. The client is read first; a 404 means it is gone.
import { isApiError } from "@nomodesk/api-client";
import { PROBLEM_CODES } from "@nomodesk/shared";
import { problemKey } from "@/lib/problems";

export type DeleteFailure =
  /** The typed name did not match on the server (400): shown on the field. */
  | { kind: "mismatch" }
  /** A definite refusal (403, 404, 503, 429, …): the catalogue text of its code, shown in the dialog. */
  | { kind: "refused"; codeKey: string; requestId: string }
  /** No answer or a server failure: the outcome is unknown until the client has been read again. */
  | { kind: "unknown" };

export function classifyDeleteFailure(error: unknown): DeleteFailure {
  if (!isApiError(error) || error.status === 0) return { kind: "unknown" };
  // 503 `storage.unavailable` is decided before anything is deleted (files exist and storage is off): a refusal.
  const definite503 = error.status === 503 && error.code === PROBLEM_CODES.storageUnavailable;
  if (error.status >= 500 && !definite503) return { kind: "unknown" };
  if (error.status === 400) return { kind: "mismatch" };
  return { kind: "refused", codeKey: problemKey(error.code), requestId: error.requestId };
}

export type ClientCheck = "gone" | "present" | "unknown";

/** The answer of the re-read: 404 (or 400 on the id) is gone, a card is present, anything else stays unknown. */
export function classifyClientCheck(result: { ok: true } | { ok: false; error: unknown }): ClientCheck {
  if (result.ok) return "present";
  const { error } = result;
  if (isApiError(error) && (error.status === 404 || error.status === 400)) return "gone";
  return "unknown";
}

export type ExportFailure =
  | { kind: "rateLimited" }
  | { kind: "refused"; codeKey: string; requestId: string }
  | { kind: "incomplete" }
  | { kind: "unsupported" };

/**
 * A failed export. A rejection that is not an ApiError came from reading the body (the stream broke half way), so
 * nothing was saved. `unsupported` is decided by the caller from the download helper's own error.
 */
export function classifyExportFailure(error: unknown): ExportFailure {
  if (!isApiError(error)) return { kind: "incomplete" };
  if (error.status === 429) return { kind: "rateLimited" };
  return { kind: "refused", codeKey: problemKey(error.code), requestId: error.requestId };
}
