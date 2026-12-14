// The session resolver (SPEC §6) and the glue between Fastify requests and `auth.api` calls.
// A request is signed in when Better Auth's getSession accepts its cookie (signature, 12 h idle timeout; the
// `/get-session` hook enforces the 7-day absolute lifetime and the active person) and the login maps to an active
// person. When getSession refreshes the session it sets a new cookie: the resolver keeps those Set-Cookie lines and
// the auth module's onSend hook adds them to whatever answer the request gets.
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Db } from "../../db/client.js";
import type { AuthContext, SessionResolver } from "../../lib/types.js";
import type { NomodeskAuth } from "./better-auth.js";
import { isPastAbsoluteLifetime } from "./lifetime.js";
import { activePersonOfLogin } from "./people.js";

/** Headers for an `auth.api` call: the cookie, the user agent and the client IP as Fastify resolved it (TRUST_PROXY). */
export function authRequestHeaders(request: FastifyRequest): Headers {
  const headers = new Headers();
  const cookie = request.headers.cookie;
  if (typeof cookie === "string" && cookie !== "") headers.set("cookie", cookie);
  const userAgent = request.headers["user-agent"];
  if (typeof userAgent === "string" && userAgent !== "") headers.set("user-agent", userAgent);
  headers.set("x-forwarded-for", request.ip);
  return headers;
}

/** The Set-Cookie lines of a Better Auth answer. */
export function setCookieLines(headers: Headers | null | undefined): string[] {
  return headers ? headers.getSetCookie() : [];
}

/** Adds the Set-Cookie lines of a Better Auth answer to the reply. */
export function applySetCookies(reply: FastifyReply, headers: Headers | null | undefined): void {
  for (const line of setCookieLines(headers)) reply.header("set-cookie", line);
}

export interface ResolvedSession {
  auth: AuthContext;
  sessionId: string;
}

interface SessionPayload {
  session: { id: string; userId: string; createdAt: Date | string };
  user: { id: string };
}

export interface SessionService {
  /** The caller's session and person, or null; memoised per request. */
  resolve(request: FastifyRequest): Promise<ResolvedSession | null>;
  /** The SessionResolver installed with `app.setSessionResolver`. */
  resolver: SessionResolver;
  /** Set-Cookie lines from a session refresh during this request (taken once). */
  takePendingCookies(request: FastifyRequest): string[];
}

export function createSessionService(auth: NomodeskAuth, db: Db): SessionService {
  const resolved = new WeakMap<FastifyRequest, Promise<ResolvedSession | null>>();
  const pending = new WeakMap<FastifyRequest, string[]>();

  async function load(request: FastifyRequest): Promise<ResolvedSession | null> {
    if (!request.headers.cookie) return null;
    const result = (await auth.api.getSession({ headers: authRequestHeaders(request), returnHeaders: true })) as {
      headers: Headers | null;
      response: SessionPayload | null;
    };
    const cookies = setCookieLines(result.headers);
    if (cookies.length > 0) pending.set(request, cookies);
    const payload = result.response;
    if (!payload) return null;
    // The hook already refused an over-age session; this keeps the rule true for the payload actually returned.
    if (isPastAbsoluteLifetime(payload.session.createdAt)) return null;
    const person = await activePersonOfLogin(db, payload.user.id);
    if (!person) return null;
    return {
      sessionId: payload.session.id,
      auth: { personId: person.personId, practiceId: person.practiceId, isAdmin: person.isAdmin, authUserId: payload.user.id },
    };
  }

  const resolve = (request: FastifyRequest) => {
    let entry = resolved.get(request);
    if (!entry) {
      entry = load(request);
      resolved.set(request, entry);
    }
    return entry;
  };

  return {
    resolve,
    resolver: async (request) => {
      const session = await resolve(request);
      return session ? { ...session.auth } : null;
    },
    takePendingCookies(request) {
      const lines = pending.get(request) ?? [];
      pending.delete(request);
      return lines;
    },
  };
}
