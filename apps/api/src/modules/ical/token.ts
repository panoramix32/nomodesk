// The calendar-feed token (SPEC §4.10, ADR-21). A credential: 32 random bytes from the operating system's CSPRNG,
// base64url (43 characters, 256 bits). It is returned once, inside the feed URL of the create answer; the database holds
// only its SHA-256 (hex, the format the `calendar_feeds_token_hash_check` constraint accepts). A presented token is
// hashed whatever its length or content and the stored hash is compared in constant time. The token itself is never
// logged, audited, put in an error or used as a rate-limit key (the hash is).
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const FEED_TOKEN_BYTES = 32;
export const FEED_FILE_NAME = "nomodesk.ics";

/** A new feed token: 32 random bytes, base64url without padding. */
export function newFeedToken(): string {
  return randomBytes(FEED_TOKEN_BYTES).toString("base64url");
}

/** SHA-256 of the token's UTF-8 bytes, lowercase hex (64 characters). Any string, malformed or not, has one. */
export function hashFeedToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

const HEX_64 = /^[0-9a-f]{64}$/;

/** Two SHA-256 hex digests compared in constant time; false for anything that is not one. */
export function sameFeedHash(a: string, b: string): boolean {
  if (!HEX_64.test(a) || !HEX_64.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

/** `PUBLIC_API_URL/ical/<token>/nomodesk.ics`. */
export function feedUrl(apiUrl: string, token: string): string {
  return `${apiUrl.replace(/\/+$/, "")}/ical/${encodeURIComponent(token)}/${FEED_FILE_NAME}`;
}
