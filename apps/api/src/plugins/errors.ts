// Error model (SPEC §5): every failure leaves as RFC 9457 problem+json. Expected failures are AppErrors; Fastify's own
// client errors (validation, body too large, bad JSON, unsupported media type, rate limit) are mapped to stable codes;
// anything else is a 500 `internal`. The body never carries an error message, a stack, SQL or the offending value
// (validation errors keep only the field path and the zod issue code); the error goes to the log, in the allow-listed
// form of lib/safe-error.ts, with the request id that the UI shows.
import type { ProblemFieldError } from "@nomodesk/shared";
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { AppError, PROBLEM_CODES, PROBLEM_CONTENT_TYPE, problemBody, type ProblemExtra } from "../lib/problem.js";

interface ValidationIssue {
  instancePath?: string;
  keyword?: string;
  /** The zod issue message; read only to match it against {@link CARRIED_CODES}, never sent as such. */
  message?: string;
  /** The rest of the zod issue; a custom issue of the contract carries its code in `params.code`. */
  params?: unknown;
}

/**
 * Codes a zod `custom` issue of the shared contract may carry to the answer instead of "custom" (SPEC §5.2): the faults
 * of the free-text rule (`textFault`) and the invoice amount bound. An allow-list: any other custom message or code
 * still answers "custom", so no free text of an issue can ever reach the answer.
 */
export const CARRIED_CODES: ReadonlySet<string> = new Set(["control-character", "encoding", "amount.too-large"]);

function carriedParamCode(params: unknown): unknown {
  if (typeof params !== "object" || params === null) return undefined;
  const record = params as { code?: unknown; params?: unknown };
  if (record.code !== undefined) return record.code;
  const inner = record.params;
  return typeof inner === "object" && inner !== null ? (inner as { code?: unknown }).code : undefined;
}

/** The code of one issue: its zod issue code, or for a `custom` issue the allow-listed code it carries. */
export function issueCode(issue: ValidationIssue): string {
  const keyword = issue.keyword ?? "invalid";
  if (keyword !== "custom") return keyword;
  const carried = carriedParamCode(issue.params) ?? issue.message;
  return typeof carried === "string" && CARRIED_CODES.has(carried) ? carried : keyword;
}

/** `/links/0/url` -> `links.0.url`; the root -> "". */
export function issuePath(instancePath: string | undefined): string {
  return (instancePath ?? "")
    .split("/")
    .filter((segment) => segment !== "")
    .join(".");
}

/** Field errors of a Fastify validation error: path and code only, never the message or the value. */
export function fieldErrors(validation: ReadonlyArray<ValidationIssue>): ProblemFieldError[] {
  return validation.map((issue) => ({ path: issuePath(issue.instancePath), code: issueCode(issue) }));
}

const CLIENT_ERROR_CODES: Record<number, string> = {
  400: "request.invalid",
  401: PROBLEM_CODES.unauthenticated,
  403: PROBLEM_CODES.forbidden,
  404: PROBLEM_CODES.notFound,
  405: "request.method-not-allowed",
  406: "request.not-acceptable",
  413: PROBLEM_CODES.bodyTooLarge,
  415: "request.unsupported-media-type",
  429: PROBLEM_CODES.rateLimited,
};

export interface ResolvedProblem {
  status: number;
  code: string;
  extra: ProblemExtra;
  /** A server fault: logged at error level with the full error. */
  internal: boolean;
}

/** Maps any thrown value to the problem that is sent. */
export function resolveProblem(error: unknown): ResolvedProblem {
  if (error instanceof AppError) {
    return { status: error.status, code: error.code, extra: error.extra, internal: error.status >= 500 };
  }
  const err = (error ?? {}) as Partial<FastifyError> & { validation?: ValidationIssue[] };
  if (Array.isArray(err.validation)) {
    return {
      status: 400,
      code: PROBLEM_CODES.validation,
      extra: { errors: fieldErrors(err.validation) },
      internal: false,
    };
  }
  const status = typeof err.statusCode === "number" ? err.statusCode : 500;
  if (status >= 400 && status < 500) {
    return { status, code: CLIENT_ERROR_CODES[status] ?? "request.invalid", extra: {}, internal: false };
  }
  return { status: 500, code: PROBLEM_CODES.internal, extra: {}, internal: true };
}

/** Sends a problem answer on `reply`. */
export function sendProblem(
  request: FastifyRequest,
  reply: FastifyReply,
  status: number,
  code: string,
  extra: ProblemExtra = {},
): FastifyReply {
  if (typeof extra.retryAfter === "number") reply.header("retry-after", String(Math.max(1, Math.ceil(extra.retryAfter))));
  return reply
    .code(status)
    .type(PROBLEM_CONTENT_TYPE)
    .send(problemBody(status, code, request.id, extra));
}

async function errorsPlugin(app: FastifyInstance): Promise<void> {
  app.setErrorHandler((error, request, reply) => {
    const resolved = resolveProblem(error);
    if (resolved.internal) {
      // `err` passes the logger's allow-list (lib/safe-error.ts): class, SQLSTATE or other code, pg object names and
      // stack frames, never a database message, the SQL or its parameters. With the route and the request id the
      // operator finds the failing statement in the code.
      request.log.error(
        { err: error, code: resolved.code, method: request.method, route: request.routeOptions?.url ?? null },
        "request failed",
      );
    } else {
      request.log.info({ status: resolved.status, code: resolved.code }, "request rejected");
    }
    return sendProblem(request, reply, resolved.status, resolved.code, resolved.extra);
  });

  app.setNotFoundHandler((request, reply) => sendProblem(request, reply, 404, PROBLEM_CODES.notFound));
}

export default fp(errorsPlugin, { name: "nomodesk-errors", fastify: "5.x" });
