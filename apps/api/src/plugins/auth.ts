// Default-deny authentication (SPEC §5 auth levels, §6). Every route is `user` unless its config says otherwise:
// defineRoute copies the contract entry's level into the route config, and a route registered any other way without
// an explicit `config.auth` is forced to `user` here (onRoute) and again at request time. The session resolver is
// pluggable: the auth module (T-6) installs the Better Auth one; until then nobody is signed in. Runs in onRequest,
// after the Origin check and before the body is read, so a rejected request never reaches validation or a handler.
import { AUTH_LEVELS, type AuthLevel } from "@nomodesk/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { PROBLEM_CODES, problem } from "../lib/problem.js";
import type { AuthContext, SessionResolver } from "../lib/types.js";

export interface AuthPluginOptions {
  /** A resolver injected by the caller (tests); it wins over any later `setSessionResolver`. */
  sessionResolver?: SessionResolver;
}

/** Nobody is signed in: the default until the auth module installs its resolver. */
export const noSession: SessionResolver = async () => null;

/** The auth level of a route config; anything missing or unknown is `user` (default deny). */
export function routeAuthLevel(config: { auth?: unknown } | undefined): AuthLevel {
  const level = config?.auth;
  return typeof level === "string" && (AUTH_LEVELS as readonly string[]).includes(level) ? (level as AuthLevel) : "user";
}

/** The verdict for a level and a resolved caller: null = allowed, otherwise the HTTP status to answer. */
export function authorize(level: AuthLevel, auth: AuthContext | null): null | 401 | 403 {
  if (level === "public") return null;
  if (!auth) return 401;
  if (level === "admin" && !auth.isAdmin) return 403;
  return null;
}

/** @fastify/cors answers preflights on its own `OPTIONS *` route; a preflight never carries credentials. */
function isCorsPreflightRoute(request: FastifyRequest): boolean {
  return request.method === "OPTIONS" && request.routeOptions.url === "*";
}

async function authPlugin(app: FastifyInstance, options: AuthPluginOptions): Promise<void> {
  let resolver: SessionResolver = options.sessionResolver ?? noSession;
  const locked = options.sessionResolver !== undefined;

  app.decorate("setSessionResolver", (next: SessionResolver) => {
    if (locked) {
      app.log.debug("session resolver override in place; setSessionResolver ignored");
      return;
    }
    resolver = next;
  });
  app.decorateRequest("auth", null);

  app.addHook("onRoute", (route) => {
    const level = routeAuthLevel(route.config);
    route.config = { ...(route.config ?? {}), auth: level } as typeof route.config;
  });

  app.addHook("onRequest", async (request) => {
    if (request.is404 || isCorsPreflightRoute(request)) return;
    const level = routeAuthLevel(request.routeOptions.config);
    if (level === "public") return;
    const auth = await resolver(request);
    const verdict = authorize(level, auth);
    if (verdict === 401) throw problem(401, PROBLEM_CODES.unauthenticated);
    if (verdict === 403) throw problem(403, PROBLEM_CODES.forbidden);
    request.auth = auth;
  });
}

export default fp(authPlugin, { name: "nomodesk-auth", fastify: "5.x" });
