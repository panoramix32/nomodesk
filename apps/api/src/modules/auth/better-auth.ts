// The Better Auth instance (SPEC §6). Option names verified against better-auth 1.7.30 (@better-auth/core
// dist/types/init-options.d.mts). The library's HTTP router is never mounted: routes.ts registers the six allowed
// paths itself and calls `auth.api.*`, so every other Better Auth endpoint is unreachable (ADR-16).
//   - email and password only, sign-up disabled, 12..128 characters, Argon2id (ADR-5), every hash and verification
//     through the process-wide hash gate when one is given (SEC-1);
//   - sessions: 12 h idle (`expiresIn`), refreshed at most hourly (`updateAge`), no cookie cache, so the session token
//     is the only cookie; the 7-day absolute lifetime is the `/get-session` before-hook below (ADR-17);
//   - a session is only created for a login whose person is active (`databaseHooks.session.create.before`);
//   - reset tokens live 60 minutes, are stored hashed, revoke every session when used, and the mail links to
//     PUBLIC_WEB_URL/reset-password, never to the API;
//   - Better Auth's own rate limiter is off (the API's limits of SPEC §5.1 apply); telemetry is off;
//   - its log lines carry the message only, never the arguments (which can hold users, tokens or URLs).
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { deleteSessionCookie } from "better-auth/cookies";
import { AUTH_BASE_PATH } from "@nomodesk/shared";
import type { FastifyBaseLogger } from "fastify";
import type { Env } from "../../config/env.js";
import type { Db } from "../../db/client.js";
import { authAccount, authSession, authUser, authVerification } from "../../db/schema/auth.js";
import type { Mailer } from "../mail/mailer.js";
import type { HashGate } from "./hash-gate.js";
import { activePersonOfLogin } from "./people.js";
import { hashPassword, PASSWORD_MAX, PASSWORD_MIN, verifyPassword } from "./password.js";
import { IDLE_TIMEOUT_SECONDS, RESET_TOKEN_TTL_SECONDS, SESSION_UPDATE_AGE_SECONDS, sessionGate } from "./lifetime.js";
import { resetPageUrl } from "./tokens.js";

export const COOKIE_PREFIX = "nomodesk";

export interface BetterAuthDeps {
  config: Pick<
    Env,
    "NODE_ENV" | "AUTH_SECRET" | "PUBLIC_API_URL" | "PUBLIC_WEB_URL" | "CORS_ORIGINS" | "LOG_LEVEL"
  >;
  db: Db;
  mailer: Mailer;
  log: FastifyBaseLogger;
  /** Bounds concurrent Argon2id work (modules/auth/hash-gate.ts); without one, hashes run unbounded (CLI, tests). */
  passwordGate?: HashGate;
}

/** The cookie header without the cookie `name` (other cookies are kept). */
export function withoutCookie(cookieHeader: string | null, name: string): string {
  if (!cookieHeader) return "";
  const cookieName = (part: string) => {
    const eq = part.indexOf("=");
    return (eq === -1 ? part : part.slice(0, eq)).trim();
  };
  return cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part !== "" && cookieName(part) !== name)
    .join("; ");
}

type BetterAuthLevel = "debug" | "info" | "warn" | "error";

function betterAuthLogger(log: FastifyBaseLogger, level: Env["LOG_LEVEL"]) {
  const child = log.child({ source: "better-auth" });
  const threshold: BetterAuthLevel = level === "debug" || level === "trace" ? "debug" : "warn";
  return {
    disabled: level === "silent",
    level: threshold,
    // Only the message: the extra arguments can be users, sessions, tokens or URLs.
    log: (logLevel: BetterAuthLevel, message: string) => {
      child[logLevel]({}, message);
    },
  };
}

/** The error a refused session creation throws: the same answer as a wrong password. */
function invalidCredentialsError(): APIError {
  return new APIError("UNAUTHORIZED", { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" });
}

export function createBetterAuth(deps: BetterAuthDeps) {
  const { config, db, mailer, log } = deps;
  const gated = <T>(fn: () => Promise<T>): Promise<T> => (deps.passwordGate ? deps.passwordGate.run(fn) : fn());

  return betterAuth({
    appName: "Nomodesk",
    baseURL: config.PUBLIC_API_URL,
    basePath: AUTH_BASE_PATH,
    secret: config.AUTH_SECRET,
    trustedOrigins: config.CORS_ORIGINS,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user: authUser, session: authSession, account: authAccount, verification: authVerification },
      transaction: true,
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      autoSignIn: false,
      requireEmailVerification: false,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
      resetPasswordTokenExpiresIn: RESET_TOKEN_TTL_SECONDS,
      revokeSessionsOnPasswordReset: true,
      password: {
        hash: (password) => gated(() => hashPassword(password)),
        verify: ({ hash, password }) => gated(() => verifyPassword(hash, password)),
      },
      sendResetPassword: async ({ user, token }) => {
        if (!mailer.enabled) return;
        // A deactivated person gets no mail; the answer to the request is the same either way.
        if (!(await activePersonOfLogin(db, user.id))) return;
        const url = resetPageUrl(config.PUBLIC_WEB_URL, token);
        // Not awaited: the answer must not wait for (or reveal) the SMTP exchange of a known address.
        void mailer.send({ to: user.email, template: "reset", data: { url } }).catch((err: unknown) => {
          log.error({ errName: err instanceof Error ? err.name : "unknown" }, "password reset mail failed");
        });
      },
    },
    verification: { storeIdentifier: "hashed" },
    session: {
      expiresIn: IDLE_TIMEOUT_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS,
      cookieCache: { enabled: false },
    },
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    advanced: {
      cookiePrefix: COOKIE_PREFIX,
      useSecureCookies: config.NODE_ENV === "production",
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", path: "/" },
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
    },
    logger: betterAuthLogger(log, config.LOG_LEVEL),
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            if (!(await activePersonOfLogin(db, session.userId))) throw invalidCredentialsError();
          },
        },
      },
    },
    hooks: {
      // ADR-17: `/get-session` (the HTTP path and every `auth.api.getSession` call, including the session resolver's)
      // never reports or refreshes a session past the absolute lifetime or of an inactive person: the row is deleted
      // and the endpoint runs without the session cookie, so it answers null.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/get-session") return;
        const name = ctx.context.authCookies.sessionToken.name;
        const token = await ctx.getSignedCookie(name, ctx.context.secret);
        if (!token) return;
        const verdict = await sessionGate(db, token);
        if (verdict === "ok" || verdict === "unknown") return;
        deleteSessionCookie(ctx);
        return { context: { headers: new Headers({ cookie: withoutCookie(ctx.headers?.get("cookie") ?? null, name) }) } };
      }),
    },
  });
}

export type NomodeskAuth = ReturnType<typeof createBetterAuth>;
