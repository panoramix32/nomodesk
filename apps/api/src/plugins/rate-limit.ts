// The global limit of SPEC §5.1: 300 requests per minute per signed-in person (SPEC §12.3). It runs as a preHandler, after
// authentication, so the key is the person; the IP is used only when there is no person, and unauthenticated requests
// are left to the per-route limits (lib/rate-limit.ts). Counters live in process memory (ADR-6) on the system clock.
import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { defaultLimitKey, rateLimited } from "../lib/rate-limit.js";

export const AUTHENTICATED_LIMIT = { max: 300, windowMs: 60_000 } as const;

async function rateLimitPlugin(app: FastifyInstance): Promise<void> {
  await app.register(rateLimit, {
    global: true,
    hook: "preHandler",
    max: AUTHENTICATED_LIMIT.max,
    timeWindow: AUTHENTICATED_LIMIT.windowMs,
    keyGenerator: defaultLimitKey,
    allowList: (request) => request.auth === null,
    errorResponseBuilder: (_request, context) => rateLimited(Math.ceil(context.ttl / 1000)),
  });
}

export default fp(rateLimitPlugin, { name: "nomodesk-rate-limit", fastify: "5.x" });
