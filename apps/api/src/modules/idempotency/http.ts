// The Fastify side of the Idempotency-Key (SPEC §4.2, §5.5): only the handlers of the two routes marked `idempotent`
// call these, so every other route ignores the header (not validated, nothing stored). The key is read and checked
// before the transaction opens; a stored answer is sent as stored.
import { IDEMPOTENCY_HEADER, routes } from "@nomodesk/shared";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { AuthContext } from "../../lib/types.js";
import { parseIdempotencyKey, requestHash, type IdempotencyClaim, type IdempotentOutcome, type IdempotentRouteKey } from "./service.js";

const HEADER = IDEMPOTENCY_HEADER.toLowerCase();

/**
 * The claim of a request on an idempotent route: null without the header (a new write every time, as before wave 4);
 * 400 `idempotency.key-invalid` for a malformed or repeated header. Call it after the body was validated (the hash
 * covers the validated body and the path parameters).
 */
export function idempotencyClaimOf(
  request: FastifyRequest,
  routeKey: IdempotentRouteKey,
  auth: AuthContext,
): IdempotencyClaim | null {
  if ((routes[routeKey] as { idempotent?: true }).idempotent !== true) {
    throw new Error(`route ${routeKey} is not marked idempotent in the contract`);
  }
  const key = parseIdempotencyKey(request.headers[HEADER]);
  if (key === null) return null;
  return {
    scope: { practiceId: auth.practiceId, personId: auth.personId, routeKey, key },
    requestHash: requestHash(routeKey, request.params, request.body),
  };
}

/** Sends an outcome: its status and its body as stored (a string, so the response serialiser does not run again). */
export function sendOutcome(reply: FastifyReply, outcome: IdempotentOutcome): FastifyReply {
  return reply.code(outcome.status).type("application/json; charset=utf-8").send(JSON.stringify(outcome.body));
}
