// Data access of people (users and external associates, SPEC §3). Every query on `people` is scoped by practice_id; a
// person of another practice is never found. The login tables (`auth_*`) have no practice column: they are reached
// only through a person row of the caller's practice, or by the globally unique login e-mail.
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { people } from "../../db/schema/index.js";
import { authAccount, authSession, authUser, authVerification } from "../../db/schema/auth.js";
import { CREDENTIAL_PROVIDER } from "../auth/admin.js";
import { sortPeople } from "./order.js";

export type PersonRow = typeof people.$inferSelect;
export type NewPerson = Omit<typeof people.$inferInsert, "id" | "practiceId" | "createdAt" | "updatedAt">;

export const peopleRepo = {
  /** One person of the practice (active or not), or null. */
  async getById(db: Db | Tx, practiceId: string, personId: string): Promise<PersonRow | null> {
    const rows = await (db as Db)
      .select()
      .from(people)
      .where(and(eq(people.practiceId, practiceId), eq(people.id, personId)))
      .limit(1);
    return rows[0] ?? null;
  },

  /** Active users and external associates: users first, then externals, each by name. */
  async listActive(db: Db | Tx, practiceId: string): Promise<PersonRow[]> {
    const rows = await (db as Db)
      .select()
      .from(people)
      .where(and(eq(people.practiceId, practiceId), eq(people.active, true)));
    return sortPeople(rows);
  },

  /** Every person of the practice, active or not, users first, then externals, each by name. */
  async listAll(db: Db | Tx, practiceId: string): Promise<PersonRow[]> {
    const rows = await (db as Db).select().from(people).where(eq(people.practiceId, practiceId));
    return sortPeople(rows);
  },

  /** One person of the practice of the given kind, its row locked `for update` until the transaction ends. */
  async lockById(tx: Tx, practiceId: string, personId: string, kind: PersonRow["kind"]): Promise<PersonRow | null> {
    const rows = await tx
      .select()
      .from(people)
      .where(and(eq(people.practiceId, practiceId), eq(people.id, personId), eq(people.kind, kind)))
      .limit(1)
      .for("update");
    return rows[0] ?? null;
  },

  /**
   * The person when still an active user of the practice, its row locked `for share` until the transaction ends (the
   * invitation mail after the commit). A deactivation holds `for update` on the same row: one that committed first
   * makes this null (the condition is re-checked after the wait); one that starts later waits for this transaction.
   */
  async lockActiveUserShared(tx: Tx, practiceId: string, personId: string): Promise<PersonRow | null> {
    const rows = await tx
      .select()
      .from(people)
      .where(
        and(
          eq(people.practiceId, practiceId),
          eq(people.id, personId),
          eq(people.kind, "user"),
          eq(people.active, true),
        ),
      )
      .limit(1)
      .for("share");
    return rows[0] ?? null;
  },

  /**
   * Ids of the admins of the practice who can sign in (the last-admin guard, SPEC §6.1): active users with the admin
   * flag whose login has a password. Every active admin row is locked `for update` in id order, the ones without a
   * password too (the lock set and order every caller of the guard relies on); a row changed by a transaction this one
   * waited for is re-checked against the condition after the wait. The passwords are read after the locks, in the same
   * transaction, by a new statement, so they reflect every write that committed before the locks were granted. A login
   * without a password (an open invitation) and a user without a login do not count.
   */
  async lockActiveAdminIds(tx: Tx, practiceId: string): Promise<string[]> {
    const rows = await tx
      .select({ id: people.id, authUserId: people.authUserId })
      .from(people)
      .where(
        and(
          eq(people.practiceId, practiceId),
          eq(people.kind, "user"),
          eq(people.isAdmin, true),
          eq(people.active, true),
        ),
      )
      .orderBy(asc(people.id))
      .for("update");
    const withPassword = await peopleRepo.loginsWithPassword(
      tx,
      rows.flatMap((r) => (r.authUserId ? [r.authUserId] : [])),
    );
    return adminsWhoCanSignIn(rows, withPassword);
  },

  async insert(tx: Tx, practiceId: string, values: NewPerson): Promise<PersonRow> {
    const rows = await tx
      .insert(people)
      .values({ ...values, practiceId })
      .returning();
    return rows[0] as PersonRow;
  },

  async update(tx: Tx, practiceId: string, personId: string, set: Partial<NewPerson>): Promise<PersonRow> {
    const rows = await tx
      .update(people)
      .set({ ...set, updatedAt: sql`now()` })
      .where(and(eq(people.practiceId, practiceId), eq(people.id, personId)))
      .returning();
    return rows[0] as PersonRow;
  },

  /**
   * True when the e-mail already belongs to a user of the practice (active or not) or to any login. Compared
   * lower-cased; the login table stores addresses lower-cased and its unique index is the last word on a race.
   */
  async emailTaken(tx: Tx, practiceId: string, email: string): Promise<boolean> {
    const person = await tx
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.practiceId, practiceId), eq(people.kind, "user"), sql`lower(${people.email}) = ${email}`))
      .limit(1);
    if (person.length > 0) return true;
    const login = await tx
      .select({ id: authUser.id })
      .from(authUser)
      .where(sql`lower(${authUser.email}) = ${email}`)
      .limit(1);
    return login.length > 0;
  },

  /** The logins among `authUserIds` that have a password (a credential account): their invitation is used. */
  async loginsWithPassword(db: Db | Tx, authUserIds: readonly string[]): Promise<Set<string>> {
    if (authUserIds.length === 0) return new Set();
    const rows = await (db as Db)
      .select({ userId: authAccount.userId })
      .from(authAccount)
      .where(and(inArray(authAccount.userId, [...authUserIds]), eq(authAccount.providerId, CREDENTIAL_PROVIDER)));
    return new Set(rows.map((r) => r.userId));
  },

  /** Ends every session of a login (deactivation), inside the caller's transaction. */
  async deleteSessions(tx: Tx, authUserId: string): Promise<void> {
    await tx.delete(authSession).where(eq(authSession.userId, authUserId));
  },

  /** Voids every outstanding invitation and reset link of a login (before a new invitation is sent). */
  async deleteVerifications(tx: Tx, authUserId: string): Promise<void> {
    await tx.delete(authVerification).where(eq(authVerification.value, authUserId));
  },
};

/** The ids, in the given order, of the admin rows whose login has a password (a credential account). */
export function adminsWhoCanSignIn(
  rows: readonly { id: string; authUserId: string | null }[],
  withPassword: ReadonlySet<string>,
): string[] {
  return rows.filter((r) => r.authUserId !== null && withPassword.has(r.authUserId)).map((r) => r.id);
}

/** Whether the invitation of a user is still open: a login without a password. */
export function invitePendingOf(
  row: Pick<PersonRow, "kind" | "authUserId">,
  withPassword: ReadonlySet<string>,
): boolean {
  return row.kind === "user" && row.authUserId !== null && !withPassword.has(row.authUserId);
}
