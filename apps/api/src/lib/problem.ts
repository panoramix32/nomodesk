// RFC 9457 problem details (SPEC §5): every error answer of the API is `application/problem+json` with `type`,
// `title`, `status`, a stable `code` and the `requestId`; validation failures add `errors: [{ path, code }]`. Never a
// stack trace, SQL, an internal name or the offending value. Handlers throw `problem(…)`; plugins/errors.ts renders it.
import { STATUS_CODES } from "node:http";
import { PROBLEM_CODES, PROBLEM_CONTENT_TYPE, type Problem, type ProblemFieldError } from "@nomodesk/shared";

export { PROBLEM_CODES, PROBLEM_CONTENT_TYPE };

/** Members a caller may add to a problem; the five core members cannot be overridden. */
export interface ProblemExtra {
  detail?: string;
  errors?: ProblemFieldError[];
  /** Seconds; rendered as the `Retry-After` header, not as a body member. */
  retryAfter?: number;
  [member: string]: unknown;
}

const RESERVED = new Set(["type", "title", "status", "code", "requestId", "retryAfter"]);

/** An expected failure with an HTTP status and a stable code. */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extra: ProblemExtra;

  constructor(status: number, code: string, extra: ProblemExtra = {}) {
    super(code);
    this.name = "AppError";
    if (!Number.isInteger(status) || status < 400 || status > 599) {
      throw new RangeError(`problem status must be 4xx or 5xx, got ${status}`);
    }
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/** `throw problem(409, "matter.archived")`. */
export function problem(status: number, code: string, extra?: ProblemExtra): AppError {
  return new AppError(status, code, extra);
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

/** The HTTP reason phrase of a status, used as the problem title. */
export function problemTitle(status: number): string {
  return STATUS_CODES[status] ?? "Error";
}

/** The body of a problem answer. Extension members come from `extra`; reserved names are ignored. */
export function problemBody(status: number, code: string, requestId: string, extra: ProblemExtra = {}): Problem {
  const body: Record<string, unknown> = {
    type: "about:blank",
    title: problemTitle(status),
    status,
    code,
    requestId,
  };
  for (const [key, value] of Object.entries(extra)) {
    if (!RESERVED.has(key) && value !== undefined) body[key] = value;
  }
  return body as Problem;
}
