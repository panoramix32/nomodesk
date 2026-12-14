// Session lifetimes (SPEC §6, ADR-17), on the real clock (SPEC §2.5; never `app.clock`):
//   idle timeout 12 hours  – Better Auth's `session.expiresIn`, refreshed at most once an hour (`updateAge`);
//   absolute lifetime 7 days – counted from `created_at`, which a refresh never rewrites.
// `sessionGate` is the one function that enforces the absolute lifetime and the active-person rule for a session
// token. The Better Auth hook on `/get-session` calls it, and the session resolver reaches it through that same hook
// (it reads the session with `auth.api.getSession`) and re-checks the result with `isPastAbsoluteLifetime`.
import { eq, lt, or } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { authSession, authVerification } from "../../db/schema/auth.js";
import { people } from "../../db/schema/people.js";

export const IDLE_TIMEOUT_SECONDS = 12 * 60 * 60;
export const SESSION_UPDATE_AGE_SECONDS = 60 * 60;
export const ABSOLUTE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
export const RESET_TOKEN_TTL_SECONDS = 60 * 60;
export const INVITE_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** True when a session created at `createdAt` is older than the absolute lifetime at `nowMs`. */
export function isPastAbsoluteLifetime(createdAt: Date | string | number, nowMs: number = Date.now()): boolean {
  const created = new Date(createdAt).getTime();
  if (Number.isNaN(created)) return true;
  return nowMs - created > ABSOLUTE_LIFETIME_MS;
}

/** The oldest `created_at` still allowed at `nowMs`. */
export function absoluteCutoff(nowMs: number = Date.now()): Date {
  return new Date(nowMs - ABSOLUTE_LIFETIME_MS);
}

export type SessionVerdict = "ok" | "unknown" | "over-age" | "inactive";

/**
 * Checks the session behind `token`: `over-age` when it is older than the absolute lifetime, `inactive` when its
 * login has no active person; both delete the session row. `unknown` when no row has that token, `ok` otherwise
 * (the idle timeout is Better Auth's check).
 */
export async function sessionGate(db: Db, token: string, nowMs: number = Date.now()): Promise<SessionVerdict> {
  const rows = await db
    .select({ id: authSession.id, createdAt: authSession.createdAt, active: people.active })
    .from(authSession)
    .leftJoin(people, eq(people.authUserId, authSession.userId))
    .where(eq(authSession.token, token))
    .limit(1);
  const row = rows[0];
  if (!row) return "unknown";
  const verdict: SessionVerdict = isPastAbsoluteLifetime(row.createdAt, nowMs)
    ? "over-age"
    : row.active !== true
      ? "inactive"
      : "ok";
  if (verdict !== "ok") await db.delete(authSession).where(eq(authSession.id, row.id));
  return verdict;
}

/** The `auth.cleanup` job (SPEC §2.3): expired or over-age sessions and expired verification tokens. */
export async function cleanupAuth(db: Db, nowMs: number = Date.now()): Promise<{ sessions: number; verifications: number }> {
  const now = new Date(nowMs);
  const sessions = await db
    .delete(authSession)
    .where(or(lt(authSession.expiresAt, now), lt(authSession.createdAt, absoluteCutoff(nowMs))))
    .returning({ id: authSession.id });
  const verifications = await db
    .delete(authVerification)
    .where(lt(authVerification.expiresAt, now))
    .returning({ id: authVerification.id });
  return { sessions: sessions.length, verifications: verifications.length };
}
