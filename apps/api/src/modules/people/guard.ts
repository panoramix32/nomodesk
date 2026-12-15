// Small pieces the admin handlers of the people and taxonomy modules share: the explicit admin check every admin
// handler makes on top of the default-deny hook (plugins/auth.ts already answers 403 before the body is read), the
// field-error problem, and the recognition of a unique-index violation.
import { PROBLEM_CODES } from "@nomodesk/shared";
import type { FastifyRequest } from "fastify";
import { problem, type AppError } from "../../lib/problem.js";
import type { AuthContext } from "../../lib/types.js";
import { requireAuth } from "../practice/auth.js";

/**
 * The caller of an admin route. The default-deny hook has already refused anyone else; this second check keeps a
 * handler safe if it is ever registered with a weaker level by mistake.
 */
export function requireAdmin(request: FastifyRequest): AuthContext {
  const auth = requireAuth(request);
  if (!auth.isAdmin) throw problem(403, PROBLEM_CODES.forbidden);
  return auth;
}

/** 400 `validation.failed` naming one field. */
export function fieldError(path: string, code: string): AppError {
  return problem(400, PROBLEM_CODES.validation, { errors: [{ path, code }] });
}

/** 409 for a value that collides with an existing row, naming the field (the problem code stays `validation.failed`). */
export function fieldConflict(path: string, code: string): AppError {
  return problem(409, PROBLEM_CODES.validation, { errors: [{ path, code }] });
}

/** True for a Postgres unique violation (23505), optionally on one of the named constraints. */
export function isUniqueViolation(error: unknown, constraints?: readonly string[]): boolean {
  const e = findPgError(error);
  if (!e || e.code !== "23505") return false;
  return constraints === undefined || (typeof e.constraint === "string" && constraints.includes(e.constraint));
}

interface PgErrorLike {
  code?: unknown;
  constraint?: unknown;
}

/** The pg error itself or the one Drizzle wraps as `cause`. */
function findPgError(error: unknown): PgErrorLike | null {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current && typeof current === "object"; depth += 1) {
    const candidate = current as PgErrorLike & { cause?: unknown };
    if (typeof candidate.code === "string" && /^[0-9A-Z]{5}$/.test(candidate.code)) return candidate;
    current = candidate.cause;
  }
  return null;
}
