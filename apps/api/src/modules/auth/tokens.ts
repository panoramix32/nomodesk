// Single-use tokens of the password flows. A reset token and an invitation token are the same thing to Better Auth: a
// verification row whose identifier is `reset-password:<token>` and whose value is the auth user id; only the expiry
// differs (60 minutes, 7 days). The identifier is stored hashed (`verification.storeIdentifier: "hashed"`, SHA-256,
// base64url without padding, as Better Auth hashes it), so the database never holds a usable token.
// Links always point at the web app's reset page, never at the API (Better Auth's GET /auth/reset-password/:token is
// not routed).
import { createHash, randomBytes } from "node:crypto";

export const RESET_IDENTIFIER_PREFIX = "reset-password:";

/** A new URL-safe token with 192 bits of entropy. */
export function newToken(): string {
  return randomBytes(24).toString("base64url");
}

/** What Better Auth stores for an identifier under `storeIdentifier: "hashed"`. */
export function hashIdentifier(identifier: string): string {
  return createHash("sha256").update(identifier, "utf8").digest("base64url");
}

/** The stored identifier of a reset or invitation token. */
export function storedResetIdentifier(token: string): string {
  return hashIdentifier(`${RESET_IDENTIFIER_PREFIX}${token}`);
}

/** `PUBLIC_WEB_URL/reset-password?token=…` (with `invite=1` for an invitation). */
export function resetPageUrl(webUrl: string, token: string, options: { invite?: boolean } = {}): string {
  const url = new URL("reset-password", webUrl.endsWith("/") ? webUrl : `${webUrl}/`);
  url.searchParams.set("token", token);
  if (options.invite) url.searchParams.set("invite", "1");
  return url.toString();
}
