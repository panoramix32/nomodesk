// Wrappers around the six Better Auth paths the API routes (SPEC §6). They use the Better Auth client with the API
// base URL plus `/auth`, send the session cookie (`credentials: "include"`) and reject with `ApiError` like every
// other call.
import { AUTH_BASE_PATH } from "@nomodesk/shared";
import { createAuthClient } from "better-auth/client";
import { ApiError } from "./errors.js";

export interface AuthApiOptions {
  /** API base URL, e.g. `https://api.example.org` or, behind a path prefix, `https://app.example.org/api`. */
  baseUrl: string;
  fetch?: typeof fetch;
}

export interface AuthSession {
  user: { id: string; email: string; name: string };
  session: { id: string; expiresAt: string | Date };
}

export interface AuthApi {
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  /** Same answer whether or not the email exists. `redirectTo` is the web page that receives `?token=`. */
  requestPasswordReset(email: string, redirectTo?: string): Promise<void>;
  resetPassword(token: string, newPassword: string): Promise<void>;
  /** Revokes the user's other sessions (SPEC §6). */
  changePassword(currentPassword: string, newPassword: string): Promise<void>;
  /** The Better Auth session, or null without one. */
  getSession(): Promise<AuthSession | null>;
}

interface BetterAuthResult<T> {
  data: T | null;
  error: (Record<string, unknown> & { status: number }) | null;
}

/** Better Auth's `INVALID_EMAIL_OR_PASSWORD` → `auth.invalid-email-or-password`; the API's own codes are kept. */
export function authErrorCode(status: number, code: unknown): string {
  if (typeof code === "string" && code !== "") {
    if (/^[A-Z0-9_]+$/.test(code)) return `auth.${code.toLowerCase().replace(/_/g, "-")}`;
    return code;
  }
  if (status === 429) return "rate-limited";
  if (status === 401) return "auth.unauthenticated";
  return `auth.http-${status}`;
}

async function unwrap<T>(call: () => Promise<BetterAuthResult<T>>): Promise<T | null> {
  let result: BetterAuthResult<T>;
  try {
    result = await call();
  } catch (cause) {
    throw ApiError.network(cause);
  }
  if (result.error) {
    const { status, code, requestId, errors, title, detail } = result.error;
    throw ApiError.fromBody(status, { code: authErrorCode(status, code), requestId, errors, title, detail });
  }
  return result.data;
}

export function createAuthApi(options: AuthApiOptions): AuthApi {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  let client: ReturnType<typeof makeClient> | undefined;

  function makeClient() {
    return createAuthClient({
      // The auth path is part of the base URL because Better Auth ignores `basePath` when the base URL already has a
      // path (`https://host/api`, the API behind a prefix on the web domain) and would call `/api/sign-in/email`.
      baseURL: `${baseUrl}${AUTH_BASE_PATH}`,
      fetchOptions: {
        credentials: "include",
        customFetchImpl: (input, init) => (options.fetch ?? globalThis.fetch)(input, init),
      },
    });
  }
  // Created on first use, so a client that never signs in sets up no Better Auth state.
  const auth = () => (client ??= makeClient());

  return {
    async signIn(email, password) {
      await unwrap(() => auth().signIn.email({ email, password }));
    },
    async signOut() {
      await unwrap(() => auth().signOut());
    },
    async requestPasswordReset(email, redirectTo) {
      await unwrap(() => auth().requestPasswordReset(redirectTo ? { email, redirectTo } : { email }));
    },
    async resetPassword(token, newPassword) {
      await unwrap(() => auth().resetPassword({ token, newPassword }));
    },
    async changePassword(currentPassword, newPassword) {
      await unwrap(() => auth().changePassword({ currentPassword, newPassword, revokeOtherSessions: true }));
    },
    async getSession() {
      const data = await unwrap(() => auth().getSession());
      return (data as AuthSession | null) ?? null;
    },
  };
}
