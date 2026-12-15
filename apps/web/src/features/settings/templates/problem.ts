// What a failed or refused template save is, for the editor: fields to mark (from the shared schema before sending, from the
// API's field errors after), a template that was archived under the editor, a template that is gone, a refusal (nothing was
// written) or an outcome nobody knows (no answer, a server fault: a create may exist already, so it is never repeated by itself).
import { INVALID_RESPONSE_CODE, isApiError, type ApiError } from "@nomodesk/api-client";
import { PROBLEM_CODES, SaveTemplateRequest } from "@nomodesk/shared";

/** The reason a field is marked; each has a sentence in the catalogue (`errors.*` of this namespace or `errors.codes`). */
export type FieldProblem =
  | "required"
  | "tooLong"
  | "tooMany"
  | "offset"
  | "anchorUnnamed"
  | "control-character"
  | "encoding"
  | "template.duplicate-name"
  | "template.duplicate-anchor"
  | "template.unknown-anchor"
  | "template.owner-required"
  | "person.unknown"
  | "category.archived"
  | "invalid";

export type FieldErrors = Record<string, FieldProblem>;

export type WriteOutcome =
  | { kind: "fields"; fields: FieldErrors }
  | { kind: "archived" }
  | { kind: "gone" }
  | { kind: "unknown" }
  | { kind: "refused"; error: ApiError | null };

const KNOWN_CODES: readonly string[] = [
  "control-character",
  "encoding",
  "template.duplicate-name",
  "template.duplicate-anchor",
  "template.unknown-anchor",
  "template.owner-required",
  "person.unknown",
  "category.archived",
];

/** The paths of the request body that have a field on screen. */
const FIELD_PATH = /^(name|categoryId|anchors|steps)(\.\d+\.(label|title|howNote|anchorLabel|offsetValue|offsetUnit|ownerMode|ownerPersonId|isDeadline))?$/;

export function isFieldPath(path: string): boolean {
  return FIELD_PATH.test(path);
}

/** One issue (a zod issue code, a carried code or a code of this API) at a path, as the reason shown on that field. */
export function problemOf(path: string, code: string): FieldProblem {
  if (path.endsWith(".offsetValue")) return "offset";
  if (KNOWN_CODES.includes(code)) return code as FieldProblem;
  if (path === "categoryId") return "required";
  if (path.endsWith(".anchorLabel") && (code === "too_small" || code === "invalid_type")) return "anchorUnnamed";
  if (code === "too_small" || code === "invalid_type") return "required";
  if (code === "too_big") return path === "steps" || path === "anchors" ? "tooMany" : "tooLong";
  return "invalid";
}

/** The first problem of each path wins; an issue is kept only when its path has a field. */
function collect(issues: readonly { path: string; code: string }[]): FieldErrors {
  const fields: FieldErrors = {};
  for (const issue of issues) {
    if (!isFieldPath(issue.path) || fields[issue.path] !== undefined) continue;
    fields[issue.path] = problemOf(issue.path, issue.code);
  }
  return fields;
}

/**
 * The shared request schema run on the request the draft would send: the same limits, offsets (0 to 3650, whole numbers),
 * named-date and owner rules as the API, so nothing that the schema refuses is ever sent.
 */
export function validateRequest(body: SaveTemplateRequest): FieldErrors {
  const parsed = SaveTemplateRequest.safeParse(body);
  if (parsed.success) return {};
  return collect(
    parsed.error.issues.map((issue) => {
      const carried = (issue as { params?: { code?: unknown } }).params?.code;
      const code = issue.code === "custom" ? (typeof carried === "string" ? carried : issue.message) : issue.code;
      return { path: issue.path.join("."), code };
    }),
  );
}

/** True when the write may have been stored although the answer says otherwise or says nothing. */
export function isUnknownOutcome(error: unknown): boolean {
  if (!isApiError(error)) return false;
  return error.status === 0 || error.status >= 500 || error.status < 400 || error.code === INVALID_RESPONSE_CODE;
}

export function classifyWriteError(error: unknown): WriteOutcome {
  if (!isApiError(error)) return { kind: "refused", error: null };
  if (isUnknownOutcome(error)) return { kind: "unknown" };
  if (error.status === 404) return { kind: "gone" };
  if (error.status === 409 && error.code === PROBLEM_CODES.templateArchived) return { kind: "archived" };
  if (error.code === PROBLEM_CODES.templateDuplicateName) return { kind: "fields", fields: { name: "template.duplicate-name" } };
  if (error.code === PROBLEM_CODES.categoryArchived) return { kind: "fields", fields: { categoryId: "category.archived" } };
  if ((error.status === 400 || error.status === 409) && error.errors && error.errors.length > 0) {
    const fields = collect(error.errors);
    if (Object.keys(fields).length > 0) return { kind: "fields", fields };
  }
  return { kind: "refused", error };
}
