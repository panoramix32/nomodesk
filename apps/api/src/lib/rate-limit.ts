// Per-route rate limits (SPEC §5.1, ADR-6): in-process counters of @fastify/rate-limit, on the system clock (never the
// business clock). Each `limit()` call gets its own counter store, so keys of different limits never collide.
//   const exportLimit = limit(app, { key: (r) => r.auth!.personId, max: 5, windowMs: 3_600_000 });
//   defineRoute(...) with `preHandler: exportLimit.preHandler`, or `await exportLimit.consume(request)` in a handler.
// Failed-attempts-only limits (sign-in): `await l.check(request)` first (429 when the budget is spent, nothing
// counted), then `await l.hit(request)` on a failure.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { PROBLEM_CODES, problem } from "./problem.js";

export interface LimitOptions {
  /** The counter key; defaults to the person when there is a session, the client IP otherwise. */
  key?: (request: FastifyRequest) => string;
  max: number;
  windowMs: number;
}

export interface RouteLimit {
  /** Counts the request and answers 429 (with Retry-After) once the limit is exceeded. Use as a route preHandler. */
  preHandler: (request: FastifyRequest) => Promise<void>;
  /** Same as preHandler, for a call inside a handler. */
  consume: (request: FastifyRequest) => Promise<void>;
  /** 429 when the budget is already spent; counts nothing. */
  check: (request: FastifyRequest) => Promise<void>;
  /** Counts one event (a failed attempt) without rejecting. */
  hit: (request: FastifyRequest) => Promise<void>;
}

/** Person when signed in, else the client IP (behind the trusted proxy only, see TRUST_PROXY). */
export function defaultLimitKey(request: FastifyRequest): string {
  return request.auth ? `person:${request.auth.personId}` : `ip:${request.ip}`;
}

export function rateLimited(retryAfterSeconds: number) {
  return problem(429, PROBLEM_CODES.rateLimited, { retryAfter: Math.max(1, retryAfterSeconds) });
}

export function limit(app: FastifyInstance, options: LimitOptions): RouteLimit {
  if (!Number.isInteger(options.max) || options.max < 1) throw new RangeError("limit: max must be a positive integer");
  if (!Number.isInteger(options.windowMs) || options.windowMs < 1) {
    throw new RangeError("limit: windowMs must be a positive integer");
  }
  const key = options.key ?? defaultLimitKey;
  const apply = app.createRateLimit({
    max: options.max,
    timeWindow: options.windowMs,
    keyGenerator: (request) => key(request),
    // The global limiter's allow-list (unauthenticated requests) must not exempt a per-route limit.
    allowList: () => false,
  });

  const consume = async (request: FastifyRequest) => {
    const result = await apply(request);
    if (!result.isAllowed && result.isExceeded) throw rateLimited(result.ttlInSeconds);
  };
  return {
    preHandler: consume,
    consume,
    check: async (request) => {
      const result = await apply(request, { increment: false });
      if (!result.isAllowed && result.isExceeded) throw rateLimited(result.ttlInSeconds);
    },
    hit: async (request) => {
      await apply(request);
    },
  };
}
