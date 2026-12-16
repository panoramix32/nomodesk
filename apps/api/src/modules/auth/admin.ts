// AuthAdmin: the login side of user administration (SPEC §6), for the admin routes (T-23), the GDPR removal (T-24),
// the seed (T-10) and the `set-password` command. It writes the Better Auth tables directly with the same hashing and
// token storage Better Auth uses, so it needs no Better Auth instance and runs in a CLI.
//   - An invited user has an `auth_user` row and no credential account: sign-in is refused until a password is set
//     through the invitation link (the reset page) or `set-password`.
//   - `sendInvite` answers `{ sent: false }` when mail is disabled and never throws for that reason.
//   - `setPassword` revokes every session of the user.
import { and, eq } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { authAccount, authSession, authUser, authVerification } from "../../db/schema/auth.js";
import { people } from "../../db/schema/people.js";
import type { Mailer } from "../mail/mailer.js";
import { INVITE_TOKEN_TTL_MS } from "./lifetime.js";
import { assertPasswordPolicy, hashPassword } from "./password.js";
import { newToken, resetPageUrl, storedResetIdentifier } from "./tokens.js";

export const CREDENTIAL_PROVIDER = "credential";

export interface AuthAdmin {
  /** A login with a password (seed, tests). The password must hold the 12..128 rule. */
  createUserWithPassword(tx: Db | Tx, input: { email: string; name: string; password: string }): Promise<{ authUserId: string }>;
  /** A login without a password: it cannot sign in until the invitation is used or `set-password` is run. */
  createInvitedUser(tx: Db | Tx, input: { email: string; name: string }): Promise<{ authUserId: string }>;
  /** Mails a set-password link valid 7 days to the person's login; `{ sent: false }` when mail is disabled. */
  sendInvite(personId: string): Promise<{ sent: boolean }>;
  /** Sets (or first sets) the password, revokes every session and voids outstanding reset and invitation links. */
  setPassword(authUserId: string, password: string): Promise<void>;
  revokeSessions(authUserId: string): Promise<void>;
  /** Deletes the login; sessions and accounts cascade and `people.auth_user_id` is set to null. */
  deleteAuthUser(tx: Db | Tx, authUserId: string): Promise<void>;
}

export interface AuthAdminDeps {
  db: Db;
  mailer: Mailer;
  /** PUBLIC_WEB_URL: the invitation link opens its reset page. */
  webUrl: string;
  /** The real clock (token expiry, SPEC §2.5). */
  now?: () => number;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Thrown when a person has no login to invite. */
export class NoLoginError extends Error {
  constructor() {
    super("the person has no login");
    this.name = "NoLoginError";
  }
}

async function insertUser(tx: Db | Tx, input: { email: string; name: string }, emailVerified: boolean): Promise<string> {
  const id = newToken();
  await tx.insert(authUser).values({ id, name: input.name, email: normalizeEmail(input.email), emailVerified });
  return id;
}

export function createAuthAdmin(deps: AuthAdminDeps): AuthAdmin {
  const now = deps.now ?? Date.now;

  return {
    async createUserWithPassword(tx, input) {
      assertPasswordPolicy(input.password);
      const passwordHash = await hashPassword(input.password);
      const authUserId = await insertUser(tx, input, true);
      await tx.insert(authAccount).values({
        id: newToken(),
        accountId: authUserId,
        providerId: CREDENTIAL_PROVIDER,
        userId: authUserId,
        password: passwordHash,
      });
      return { authUserId };
    },

    async createInvitedUser(tx, input) {
      return { authUserId: await insertUser(tx, input, false) };
    },

    async sendInvite(personId) {
      if (!deps.mailer.enabled) return { sent: false };
      const rows = await deps.db
        .select({ authUserId: authUser.id, email: authUser.email })
        .from(people)
        .innerJoin(authUser, eq(authUser.id, people.authUserId))
        .where(eq(people.id, personId))
        .limit(1);
      const login = rows[0];
      if (!login) throw new NoLoginError();
      const token = newToken();
      await deps.db.insert(authVerification).values({
        id: newToken(),
        identifier: storedResetIdentifier(token),
        value: login.authUserId,
        expiresAt: new Date(now() + INVITE_TOKEN_TTL_MS),
      });
      await deps.mailer.send({
        to: login.email,
        template: "invite",
        data: { url: resetPageUrl(deps.webUrl, token, { invite: true }) },
      });
      return { sent: true };
    },

    async setPassword(authUserId, password) {
      assertPasswordPolicy(password);
      const passwordHash = await hashPassword(password);
      await deps.db.transaction(async (tx) => {
        const user = await tx.select({ id: authUser.id }).from(authUser).where(eq(authUser.id, authUserId)).limit(1);
        if (user.length === 0) throw new Error("no login with that id");
        await storePasswordAndRevoke(tx, authUserId, passwordHash);
      });
    },

    async revokeSessions(authUserId) {
      await deps.db.delete(authSession).where(eq(authSession.userId, authUserId));
    },

    async deleteAuthUser(tx, authUserId) {
      await tx.delete(authUser).where(eq(authUser.id, authUserId));
    },
  };
}

/**
 * Inside the caller's transaction: sets the credential's password hash (creating the credential for an invited
 * login), deletes every session of the login and voids every outstanding reset and invitation link (verification rows
 * whose value is the auth user id), so an older link can never overwrite this password. Used by `setPassword` and by
 * the public reset route (SEC-4).
 */
export async function storePasswordAndRevoke(tx: Db | Tx, authUserId: string, passwordHash: string): Promise<void> {
  const updated = await tx
    .update(authAccount)
    .set({ password: passwordHash })
    .where(and(eq(authAccount.userId, authUserId), eq(authAccount.providerId, CREDENTIAL_PROVIDER)))
    .returning({ id: authAccount.id });
  if (updated.length === 0) {
    await tx.insert(authAccount).values({
      id: newToken(),
      accountId: authUserId,
      providerId: CREDENTIAL_PROVIDER,
      userId: authUserId,
      password: passwordHash,
    });
  }
  await tx.delete(authSession).where(eq(authSession.userId, authUserId));
  await tx.delete(authVerification).where(eq(authVerification.value, authUserId));
}

/** The auth user id behind an email, or null. */
export async function findAuthUserIdByEmail(db: Db, email: string): Promise<string | null> {
  const rows = await db
    .select({ id: authUser.id })
    .from(authUser)
    .where(eq(authUser.email, normalizeEmail(email)))
    .limit(1);
  return rows[0]?.id ?? null;
}
