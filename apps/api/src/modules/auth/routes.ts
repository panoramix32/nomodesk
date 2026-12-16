// The auth module (SPEC §6, ADR-16, ADR-17). Registers exactly the six allowed Better Auth paths, each a Fastify
// route that validates its body with the shared schemas and calls `auth.api.*`; the library's router is never
// mounted, so any other `/auth/…` path is answered 404 by the not-found handler before Better Auth sees it.
// Also: the session resolver, `GET /me`, `POST /me/ready-seen`, `app.authAdmin`, `app.mailer` and the `auth.cleanup`
// job. Wrapped with fastify-plugin so the resolver's refreshed cookies (onSend) and the decorators reach every module.
//
// Answers: errors are problem+json like the rest of the API. A failed sign-in, for an unknown email, a wrong
// password, a login without a password or an inactive person, is always 401 `auth.invalid-email-or-password` with
// the same body. Bodies never carry the session token.
//
// Abuse budgets beyond SPEC §5.1 (release security review, SEC-1; values in abuse.ts): failed sign-ins, reset
// requests and reset confirms are also counted per client address whatever the email, and every password hash runs
// through one process-wide gate. The reset confirm stores the password itself (reset.ts) so that the other reset and
// invitation links of the login are voided in the same transaction (SEC-4).
// A request whose resolved address is not an internet client (the proxy itself or the compose network, SEC-12; see
// abuse.ts) skips the per-address budgets and takes the sign-in lock per email instead of per address: that address
// stands in for many people, and one of them must not lock out the rest. The per-email limits and the hash gate stay.
import {
  AUTH_PATHS,
  Email,
  NewPassword,
  PasswordInput,
  PROBLEM_CODES,
  routes,
  type AuditAction,
} from "@nomodesk/shared";
import { isAPIError } from "better-auth/api";
import { and, eq, ne } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { z } from "zod";
import { authSession, authVerification } from "../../db/schema/auth.js";
import { clientKey, createNonClientMatcher, resolveAuthLimits } from "./abuse.js";
import { createHashGate } from "./hash-gate.js";
import { hashPassword } from "./password.js";
import { applyPasswordReset, findResetOwner, RESET_INVALID_TOKEN } from "./reset.js";
import type { AuditEntry } from "../../lib/audit.js";
import { problem, type AppError } from "../../lib/problem.js";
import { limit, type RouteLimit } from "../../lib/rate-limit.js";
import { defineRoute } from "../../lib/route.js";
import { resolveMailer, type Mailer } from "../mail/mailer.js";
import { createAuthAdmin, normalizeEmail, type AuthAdmin } from "./admin.js";
import { createBetterAuth } from "./better-auth.js";
import { createKeyedLock } from "./keyed-lock.js";
import { cleanupAuth } from "./lifetime.js";
import { activePersonOfLogin, defaultPracticeId, markReadySeen, readMe } from "./people.js";
import { applySetCookies, authRequestHeaders, createSessionService } from "./session.js";

declare module "fastify" {
  interface FastifyInstance {
    /** Login administration (T-6), for the admin, privacy and seed modules. */
    authAdmin: AuthAdmin;
    /** The mailer in force: injected (tests), SMTP, or disabled when SMTP_URL is empty. */
    mailer: Mailer;
  }
}

/** SPEC §5.1: 5 failed sign-ins per 15 minutes per email and IP; 3 reset requests per hour per email and IP. */
export const SIGN_IN_LIMIT = { max: 5, windowMs: 15 * 60_000 } as const;
export const RESET_REQUEST_LIMIT = { max: 3, windowMs: 60 * 60_000 } as const;
export const AUTH_CLEANUP_JOB = { name: "auth.cleanup", cron: "20 3 * * *" } as const;
export const INVALID_CREDENTIALS = "auth.invalid-email-or-password";

const SignInBody = z.object({ email: Email, password: PasswordInput });
const RequestResetBody = z.object({ email: Email, redirectTo: z.string().max(2048).optional() });
const ResetPasswordBody = z.object({ token: z.string().min(1).max(512), newPassword: NewPassword });
const ChangePasswordBody = z.object({
  currentPassword: PasswordInput,
  newPassword: NewPassword,
  // Sent by the Better Auth client; the other sessions are revoked whatever it says (SPEC §6).
  revokeOtherSessions: z.boolean().optional(),
});

/** Better Auth's `INVALID_TOKEN` → `auth.invalid-token`. */
export function authErrorCode(code: unknown, status: number): string {
  if (typeof code === "string" && /^[A-Z0-9_]+$/.test(code)) return `auth.${code.toLowerCase().replace(/_/g, "-")}`;
  return status === 401 ? PROBLEM_CODES.unauthenticated : "auth.failed";
}

/** A Better Auth client error as a problem; anything else is rethrown (500). */
function toProblem(error: unknown): AppError {
  if (isAPIError(error) && error.statusCode >= 400 && error.statusCode < 500) {
    const body = (error.body ?? {}) as { code?: unknown };
    return problem(error.statusCode, authErrorCode(body.code, error.statusCode));
  }
  throw error;
}

function emailAndIpKey(prefix: string) {
  return (request: FastifyRequest) => {
    const email = (request.body as { email?: unknown } | undefined)?.email;
    return `${prefix}:${typeof email === "string" ? normalizeEmail(email) : ""}:${request.ip}`;
  };
}

async function authModule(app: FastifyInstance): Promise<void> {
  const { config, db } = app;
  const mailer = resolveMailer(config, app.injected.mailer);
  const limits = resolveAuthLimits(app.injected.authLimits);
  const passwordGate = createHashGate(limits.hashGate);
  const auth = createBetterAuth({ config, db, mailer, log: app.log, passwordGate });
  const sessions = createSessionService(auth, db);
  const admin = createAuthAdmin({ db, mailer, webUrl: config.PUBLIC_WEB_URL });

  app.decorate("mailer", mailer);
  app.decorate("authAdmin", admin);
  app.setSessionResolver(sessions.resolver);
  app.jobs.register(AUTH_CLEANUP_JOB.name, AUTH_CLEANUP_JOB.cron, async () => {
    await cleanupAuth(db);
  });

  // A session refreshed while resolving the caller sets a new cookie on whatever answer the request gets.
  app.addHook("onSend", async (request, reply, payload) => {
    for (const line of sessions.takePendingCookies(request)) reply.header("set-cookie", line);
    return payload;
  });

  const client = (request: FastifyRequest) => clientKey(request.ip);
  const nonClient = createNonClientMatcher([...config.TRUST_PROXY, ...config.PROXY_NETWORK]);
  let nonClientWarned = false;
  /** False for an address that is not an internet client; the first such request of the process logs one warning. */
  const isRealClient = (request: FastifyRequest): boolean => {
    if (!nonClient(request.ip)) return true;
    if (!nonClientWarned) {
      nonClientWarned = true;
      // No address in the line: the condition matters, not who triggered it.
      app.log.warn(
        { event: "auth.non-client-address" },
        "an auth request reached the api from the proxy or its network instead of a client address (IPv6 or hairpin clients behind Docker's userland proxy?): per-address budgets are skipped for it; see docs/deploy.md",
      );
    }
    return false;
  };
  /** A per-address budget that does nothing for a request from a non-client address. */
  const perClient = (budget: RouteLimit) => ({
    check: async (request: FastifyRequest) => (isRealClient(request) ? budget.check(request) : undefined),
    hit: async (request: FastifyRequest) => (isRealClient(request) ? budget.hit(request) : undefined),
    consume: async (request: FastifyRequest) => (isRealClient(request) ? budget.consume(request) : undefined),
  });
  const signInKey = emailAndIpKey("sign-in");
  const signInLimit = limit(app, { ...SIGN_IN_LIMIT, key: signInKey });
  const signInClientLimit = perClient(limit(app, { ...limits.signInFailuresPerClient, key: client }));
  const signInLock = createKeyedLock();
  const signInLockKey = (request: FastifyRequest) => (isRealClient(request) ? client(request) : signInKey(request));
  const resetLimit = limit(app, { ...RESET_REQUEST_LIMIT, key: emailAndIpKey("reset") });
  const resetClientLimit = perClient(limit(app, { ...limits.resetRequestsPerClient, key: client }));
  const resetConfirmLimit = perClient(limit(app, { ...limits.resetConfirmsPerClient, key: client }));

  const record = (request: FastifyRequest, entry: Omit<AuditEntry, "ip" | "requestId" | "entityType">) =>
    app.audit.record(db, { ...entry, entityType: "auth", ip: request.ip, requestId: request.id });

  const recordFor = async (request: FastifyRequest, authUserId: string, action: AuditAction) => {
    const person = await activePersonOfLogin(db, authUserId);
    if (person) await record(request, { practiceId: person.practiceId, actorPersonId: person.personId, action });
  };

  app.route({
    method: AUTH_PATHS.signIn.method,
    url: AUTH_PATHS.signIn.path,
    config: { auth: "public" },
    schema: { body: SignInBody },
    handler: async (request, reply) => {
      const body = request.body as z.output<typeof SignInBody>;
      // check -> verify -> hit runs under the lock of the client address: parallel attempts from one client, for one
      // email or many, are taken one at a time, so each sees the failures counted before it; at most SIGN_IN_LIMIT.max
      // are verified per email and signInFailuresPerClient.max per client. From a non-client address the lock is the
      // email + address one, which keeps the per-email bound exact without serialising everybody behind that address. A success counts nothing, and unknown email
      // and wrong password take the same path (Better Auth hashes for an unknown email too, through the same gate).
      const outcome = await signInLock(signInLockKey(request), async () => {
        await signInLimit.check(request);
        await signInClientLimit.check(request);
        try {
          const result = await auth.api.signInEmail({
            body: { email: body.email, password: body.password },
            headers: authRequestHeaders(request),
            returnHeaders: true,
          });
          return { ok: true as const, result };
        } catch (error) {
          if (!(isAPIError(error) && error.statusCode >= 400 && error.statusCode < 500)) throw error;
          await signInLimit.hit(request);
          await signInClientLimit.hit(request);
          return { ok: false as const };
        }
      });
      if (!outcome.ok) {
        // SPEC §7: one row per failed sign-in, the IP and nothing about the attempted account. The rows of one client
        // are bounded by signInFailuresPerClient: an attempt refused with 429 is never verified and writes no row.
        const practiceId = await defaultPracticeId(db);
        if (practiceId) await record(request, { practiceId, actorPersonId: null, action: "login_failed" });
        throw problem(401, INVALID_CREDENTIALS);
      }
      const { headers, response } = outcome.result;
      const person = await activePersonOfLogin(db, response.user.id);
      try {
        if (!person) throw problem(401, INVALID_CREDENTIALS);
        await record(request, { practiceId: person.practiceId, actorPersonId: person.personId, action: "login" });
      } catch (error) {
        // Fail closed: no session survives an unrecorded sign-in.
        await db.delete(authSession).where(eq(authSession.token, response.token));
        throw error;
      }
      applySetCookies(reply, headers);
      return { redirect: false, user: { id: response.user.id, email: response.user.email, name: response.user.name } };
    },
  });

  app.route({
    method: AUTH_PATHS.signOut.method,
    url: AUTH_PATHS.signOut.path,
    config: { auth: "public" },
    handler: async (request, reply) => {
      const session = await sessions.resolve(request);
      // A refresh cookie from resolving the caller must not outlive the sign-out.
      sessions.takePendingCookies(request);
      if (session) {
        await record(request, {
          practiceId: session.auth.practiceId,
          actorPersonId: session.auth.personId,
          action: "logout",
        });
      }
      const { headers } = await auth.api.signOut({ headers: authRequestHeaders(request), returnHeaders: true });
      applySetCookies(reply, headers);
      return { success: true };
    },
  });

  app.route({
    method: AUTH_PATHS.requestPasswordReset.method,
    url: AUTH_PATHS.requestPasswordReset.path,
    config: { auth: "public" },
    schema: { body: RequestResetBody },
    handler: async (request) => {
      const body = request.body as z.output<typeof RequestResetBody>;
      await resetLimit.consume(request);
      await resetClientLimit.consume(request);
      // Without mail there is nothing to send (the web page tells the user to ask the admin); same answer either way.
      if (mailer.enabled) {
        try {
          // The link is built by sendResetPassword on PUBLIC_WEB_URL; a client's redirectTo is ignored.
          await auth.api.requestPasswordReset({ body: { email: body.email }, headers: authRequestHeaders(request) });
        } catch (error) {
          throw toProblem(error);
        }
      }
      return { status: true };
    },
  });

  app.route({
    method: AUTH_PATHS.resetPassword.method,
    url: AUTH_PATHS.resetPassword.path,
    config: { auth: "public" },
    schema: { body: ResetPasswordBody },
    handler: async (request) => {
      const body = request.body as z.output<typeof ResetPasswordBody>;
      await resetConfirmLimit.consume(request);
      // An unknown or expired token costs one indexed lookup and no hash.
      if (!(await findResetOwner(db, body.token))) throw problem(400, RESET_INVALID_TOKEN);
      const passwordHash = await passwordGate.run(() => hashPassword(body.newPassword));
      const result = await applyPasswordReset(db, { token: body.token, passwordHash });
      if (!result.ok) throw problem(400, result.code);
      await recordFor(request, result.authUserId, "password_reset");
      return { status: true };
    },
  });

  app.route({
    method: AUTH_PATHS.changePassword.method,
    url: AUTH_PATHS.changePassword.path,
    config: { auth: "user" },
    schema: { body: ChangePasswordBody },
    handler: async (request) => {
      const body = request.body as z.output<typeof ChangePasswordBody>;
      const session = await sessions.resolve(request);
      if (!session) throw problem(401, PROBLEM_CODES.unauthenticated);
      let result;
      try {
        // Better Auth's own revokeOtherSessions would replace the current session too; the other sessions are
        // deleted below instead, so this device stays signed in with its original created_at.
        result = await auth.api.changePassword({
          body: { currentPassword: body.currentPassword, newPassword: body.newPassword, revokeOtherSessions: false },
          headers: authRequestHeaders(request),
        });
      } catch (error) {
        throw toProblem(error);
      }
      // One transaction: the other sessions, every outstanding reset and invitation link of the login (an older link
      // must not overwrite the password just changed, SEC-4) and the audit row.
      await db.transaction(async (tx) => {
        await tx
          .delete(authSession)
          .where(and(eq(authSession.userId, session.auth.authUserId), ne(authSession.id, session.sessionId)));
        await tx.delete(authVerification).where(eq(authVerification.value, session.auth.authUserId));
        await app.audit.record(tx, {
          practiceId: session.auth.practiceId,
          actorPersonId: session.auth.personId,
          action: "password_change",
          entityType: "auth",
          ip: request.ip,
          requestId: request.id,
        });
      });
      return { user: { id: result.user.id, email: result.user.email, name: result.user.name } };
    },
  });

  app.route({
    method: AUTH_PATHS.getSession.method,
    url: AUTH_PATHS.getSession.path,
    config: { auth: "public" },
    handler: async (request, reply) => {
      const { headers, response } = (await auth.api.getSession({
        headers: authRequestHeaders(request),
        returnHeaders: true,
      })) as { headers: Headers | null; response: { session: Record<string, unknown>; user: Record<string, unknown> } | null };
      applySetCookies(reply, headers);
      reply.header("cache-control", "no-store");
      if (!response) return reply.type("application/json; charset=utf-8").send("null");
      const { token: _token, ...session } = response.session;
      return { session, user: response.user };
    },
  });

  defineRoute(app, routes.me, async (request) => {
    const me = await readMe(db, request.auth!.personId);
    if (!me) throw problem(401, PROBLEM_CODES.unauthenticated);
    return me;
  });

  defineRoute(app, routes.meReadySeen, async (request) => {
    const caller = request.auth!;
    await db.transaction(async (tx) => {
      const changed = await markReadySeen(tx, caller.personId, new Date());
      if (changed) {
        await app.audit.record(tx, {
          practiceId: caller.practiceId,
          actorPersonId: caller.personId,
          action: "update",
          entityType: "person",
          entityId: caller.personId,
          ip: request.ip,
          requestId: request.id,
          meta: { fields: ["readySeenAt"] },
        });
      }
    });
  });
}

export default fp(authModule, { name: "nomodesk-auth-module", fastify: "5.x" });
