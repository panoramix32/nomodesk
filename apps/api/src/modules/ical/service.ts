// Rules of the calendar feed that need no framework (SPEC §4.10, §5.1): the date window, the two fetch limits and the
// rate-limit keys. The keys never hold a token: the per-token limit is keyed by the token's hash. `revokeForPerson` is
// the one entry point other modules use to remove a feed inside their own transaction.
import { addDays } from "@nomodesk/shared";
import type { Tx } from "../../db/client.js";
import { icalRepo } from "./repo.js";

/** The feed shows steps due from 30 days before to 365 days after the business date, both ends included. */
export const FEED_WINDOW = { daysBack: 30, daysAhead: 365 } as const;

/** SPEC §5.1: 60 fetches per hour per token; 30 requests per hour per IP with an unknown token. Both answer 429. */
export const FEED_LIMITS = {
  perToken: { max: 60, windowMs: 3_600_000 },
  unknownPerIp: { max: 30, windowMs: 3_600_000 },
} as const;

/** The Cache-Control of a served feed. */
export const FEED_CACHE_CONTROL = "private, max-age=300";

export interface FeedWindow {
  from: string;
  to: string;
}

export function feedWindow(today: string): FeedWindow {
  return { from: addDays(today, -FEED_WINDOW.daysBack), to: addDays(today, FEED_WINDOW.daysAhead) };
}

/** Rate-limit key of the per-token limit: the SHA-256 of the token, never the token. */
export const tokenLimitKey = (tokenHash: string): string => `ical-token:${tokenHash}`;

/** Rate-limit key of the unknown-token limit. */
export const unknownTokenLimitKey = (ip: string): string => `ical-unknown:${ip}`;

/** The fields of a `feed_revoke` audit row (the caller adds practice, actor, IP and request id). */
export interface FeedRevokeAudit {
  action: "feed_revoke";
  entityType: "calendar_feed";
  entityId: string;
  meta: { count: 1 };
}

/**
 * Removes a person's calendar feed inside the caller's transaction (the deactivation of a user, ruling W3-INT-3): the
 * old URL stops working at once and a later reactivation does not revive it, since the row is gone. Returns the fields
 * of the `feed_revoke` row to record in the same transaction, or null when the person had no feed (nothing to record).
 */
export async function revokeForPerson(tx: Tx, practiceId: string, personId: string): Promise<FeedRevokeAudit | null> {
  const feedId = await icalRepo.revoke(tx, practiceId, personId);
  if (feedId === null) return null;
  return { action: "feed_revoke", entityType: "calendar_feed", entityId: feedId, meta: { count: 1 } };
}
