// The caller of a `user` or `admin` route. The default-deny hook (plugins/auth.ts) has already answered 401 when there
// is no session, so a handler that finds none is a wiring fault (500), never a reason to serve data unscoped.
import type { FastifyRequest } from "fastify";
import type { AuthContext } from "../../lib/types.js";

export function requireAuth(request: FastifyRequest): AuthContext {
  const auth = request.auth;
  if (!auth) throw new Error(`${request.method} ${request.routeOptions.url ?? ""} reached its handler without a session`);
  return auth;
}
