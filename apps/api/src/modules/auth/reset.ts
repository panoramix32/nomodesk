// The public password reset, which is also the invitation's set-password step (SPEC §6; release security review,
// SEC-4). It does what Better Auth's resetPassword does (token lookup on the real clock, single use, credential
// created for an invited login, every session revoked) and, in the same transaction, voids every other outstanding
// reset and invitation link of the login: before this, an older 7-day invitation link could overwrite a password
// just set through a newer reset link. Token storage is Better Auth's (tokens.ts), so links issued by Better Auth and
// by AuthAdmin.sendInvite are both accepted.
import { and, eq, gt } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { authUser, authVerification } from "../../db/schema/auth.js";
import { storePasswordAndRevoke } from "./admin.js";
import { storedResetIdentifier } from "./tokens.js";

/** The problem codes Better Auth answered with (kept so the web client's handling stays the same). */
export const RESET_INVALID_TOKEN = "auth.invalid-token";
export const RESET_USER_NOT_FOUND = "auth.user-not-found";

export type ResetResult = { ok: true; authUserId: string } | { ok: false; code: typeof RESET_INVALID_TOKEN | typeof RESET_USER_NOT_FOUND };

/** The login a usable (known, unexpired) reset or invitation token belongs to, or null. Cheap: no hashing. */
export async function findResetOwner(db: Db, token: string, now: Date = new Date()): Promise<string | null> {
  const rows = await db
    .select({ authUserId: authVerification.value })
    .from(authVerification)
    .where(and(eq(authVerification.identifier, storedResetIdentifier(token)), gt(authVerification.expiresAt, now)))
    .limit(1);
  return rows[0]?.authUserId ?? null;
}

/**
 * One transaction: consume the token (a parallel request that consumed it first wins, this one answers invalid-token),
 * check the login still exists, store the new hash, delete every session and every other link of the login.
 */
export async function applyPasswordReset(
  db: Db,
  input: { token: string; passwordHash: string; now?: Date },
): Promise<ResetResult> {
  const now = input.now ?? new Date();
  return db.transaction(async (tx) => {
    const consumed = await tx
      .delete(authVerification)
      .where(and(eq(authVerification.identifier, storedResetIdentifier(input.token)), gt(authVerification.expiresAt, now)))
      .returning({ authUserId: authVerification.value });
    const authUserId = consumed[0]?.authUserId;
    if (!authUserId) return { ok: false, code: RESET_INVALID_TOKEN } as const;
    const user = await tx.select({ id: authUser.id }).from(authUser).where(eq(authUser.id, authUserId)).limit(1);
    if (user.length === 0) return { ok: false, code: RESET_USER_NOT_FOUND } as const;
    await storePasswordAndRevoke(tx, authUserId, input.passwordHash);
    return { ok: true, authUserId } as const;
  });
}
