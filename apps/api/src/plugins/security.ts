// Transport-level protections (SPEC §6 CSRF, §11.1): helmet headers, strict CORS from CORS_ORIGINS with credentials,
// and the Origin check. The Origin rule has three cases for every method other than GET, HEAD and OPTIONS:
// a foreign Origin -> 403; a Cookie header without an Origin -> 403; neither -> on to authentication. The check runs
// in onRequest, before the body is read and before any handler. Answers default to `Cache-Control: no-store`.
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import type { FastifyInstance, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { PROBLEM_CODES, problem } from "../lib/problem.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export type OriginVerdict = "allow" | "foreign-origin" | "cookie-without-origin";

/** The Origin rule as a pure function of the method, the Origin and Cookie headers and the allowed origins. */
export function checkOrigin(
  method: string,
  origin: string | undefined,
  hasCookie: boolean,
  allowedOrigins: ReadonlySet<string>,
): OriginVerdict {
  if (SAFE_METHODS.has(method.toUpperCase())) return "allow";
  if (origin !== undefined) return allowedOrigins.has(origin) ? "allow" : "foreign-origin";
  return hasCookie ? "cookie-without-origin" : "allow";
}

function headerValue(request: FastifyRequest, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

async function securityPlugin(app: FastifyInstance): Promise<void> {
  const allowed = new Set(app.config.CORS_ORIGINS);

  await app.register(helmet, {
    // JSON API: nothing here is rendered as a page, so the strictest policy applies.
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: "same-site" },
  });

  await app.register(cors, {
    origin: (origin, callback) => callback(null, origin !== undefined && allowed.has(origin)),
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
    exposedHeaders: ["Retry-After", "X-Request-Id", "Content-Disposition"],
    maxAge: 600,
  });

  app.addHook("onRequest", async (request) => {
    const verdict = checkOrigin(
      request.method,
      headerValue(request, "origin"),
      headerValue(request, "cookie") !== undefined,
      allowed,
    );
    if (verdict !== "allow") {
      request.log.info({ reason: verdict }, "origin check rejected the request");
      throw problem(403, PROBLEM_CODES.originRejected);
    }
  });

  // The request id the UI shows next to an error (SPEC §2.4). Every answer is `Cache-Control: no-store` unless its
  // route chose a policy itself (the calendar feed's `private, max-age=300`, downloads, exports): API answers carry
  // client data and must not stay in a browser's disk cache after sign-out (release security review, SEC-5).
  app.addHook("onSend", async (request, reply) => {
    reply.header("x-request-id", request.id);
    if (!reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
  });
}

export default fp(securityPlugin, { name: "nomodesk-security", fastify: "5.x" });
