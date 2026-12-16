// The write of `create-admin` (SPEC §6 "First administrator", §7, ADR-34): in ONE transaction the practice, a login with
// a password, the person who is its first administrator and one audit row, or nothing at all.
//
// The guard is on the data and inside the transaction: the transaction first takes a transaction-level advisory lock,
// then counts `practices` and `people`; any row in either refuses (DatabaseNotEmptyError, exit code 3). Two runs started
// at the same moment therefore serialise on the lock, and the second one counts the first one's committed rows (READ
// COMMITTED takes a new snapshot per statement) and refuses. The lock key is the seed's (`src/seed/index.ts`), so a
// seed and a create-admin started together cannot both find an empty database either.
//
// The login is made by AuthAdmin.createUserWithPassword (Argon2id, the 12..128 rule), the same code path as the seed.
// The audit row is validated by the audit recorder's own `toAuditRow` and inserted by its repository; `meta` holds the
// field names and the constant source only, never a value of the person and never the password.
import { count, eq, sql } from "drizzle-orm";
import type { Db, Tx } from "../db/client.js";
import { authUser } from "../db/schema/auth.js";
import { people } from "../db/schema/people.js";
import { practices } from "../db/schema/practices.js";
import { auditFailure, toAuditRow } from "../modules/audit/recorder.js";
import { auditRepo, type NewAuditRow } from "../modules/audit/repo.js";
import { normalizeEmail, type AuthAdmin } from "../modules/auth/admin.js";
import { deriveInitials } from "../modules/people/service.js";
import { peopleRepo } from "../modules/people/repo.js";

/** Shared with the seed's lock (`SEED_LOCK_KEY` in src/seed/index.ts): `pg_advisory_xact_lock(hashtext(key))`. */
export const FIRST_ADMIN_LOCK_KEY = "nomodesk-seed";
/** The time zone of every practice in v1 (SPEC §2.5). */
export const PRACTICE_TIME_ZONE = "Europe/Athens";
/** `audit_log.meta.source` of the row (SPEC §7). */
export const AUDIT_SOURCE = "create-admin";
/** `audit_log.meta.fields` of the row (SPEC §7): field names, never values. */
export const AUDIT_FIELDS = ["fullName", "email", "isAdmin"] as const;

/** The database holds a practice or a person: the command refuses and changes nothing. */
export class DatabaseNotEmptyError extends Error {
  constructor() {
    super("the database already holds a practice or a person");
    this.name = "DatabaseNotEmptyError";
  }
}

/** A login with that address is left in `auth_user` (without a person): nothing is created. */
export class LoginExistsError extends Error {
  constructor() {
    super("a login with that address exists");
    this.name = "LoginExistsError";
  }
}

export interface FirstAdminInput {
  practiceName: string;
  fullName: string;
  email: string;
  password: string;
}

export interface FirstAdminResult {
  practiceId: string;
  personId: string;
  /** The address as stored (normalised). */
  email: string;
}

/** Rows in `practices` and in `people` (any kind, active or not). */
export async function existingCounts(db: Db | Tx): Promise<{ practices: number; people: number }> {
  const [practiceRows, peopleRows] = await Promise.all([
    db.select({ n: count() }).from(practices),
    db.select({ n: count() }).from(people),
  ]);
  return { practices: Number(practiceRows[0]?.n ?? 0), people: Number(peopleRows[0]?.n ?? 0) };
}

export function isEmpty(counts: { practices: number; people: number }): boolean {
  return counts.practices === 0 && counts.people === 0;
}

/** The audit row of SPEC §7: `create` on `person`, no actor, no IP, no request id, `meta` = field names + source. */
export function firstAdminAuditRow(practiceId: string, personId: string): NewAuditRow {
  // toAuditRow validates ids, action and entity type and keeps only allow-listed meta (field names and counts);
  // the constant source is added after it, since the generic allow-list has no place for it.
  const { row } = toAuditRow({
    practiceId,
    actorPersonId: null,
    action: "create",
    entityType: "person",
    entityId: personId,
    ip: null,
    requestId: null,
    meta: { fields: [...AUDIT_FIELDS] },
  });
  return { ...row, meta: { ...row.meta, source: AUDIT_SOURCE } };
}

/**
 * Creates the practice, the login, the first administrator and the audit row in one transaction. Throws
 * DatabaseNotEmptyError (nothing written) when a practice or a person exists, LoginExistsError when `auth_user` holds
 * the address, and rethrows anything else after the rollback.
 */
export async function createFirstAdmin(
  db: Db,
  authAdmin: Pick<AuthAdmin, "createUserWithPassword">,
  input: FirstAdminInput,
): Promise<FirstAdminResult> {
  const email = normalizeEmail(input.email);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${FIRST_ADMIN_LOCK_KEY}))`);
    if (!isEmpty(await existingCounts(tx))) throw new DatabaseNotEmptyError();
    const leftover = await tx.select({ id: authUser.id }).from(authUser).where(eq(authUser.email, email)).limit(1);
    if (leftover.length > 0) throw new LoginExistsError();

    const created = await tx
      .insert(practices)
      .values({ name: input.practiceName, timezone: PRACTICE_TIME_ZONE })
      .returning({ id: practices.id });
    const practiceId = (created[0] as { id: string }).id;

    const { authUserId } = await authAdmin.createUserWithPassword(tx, {
      email,
      name: input.fullName,
      password: input.password,
    });
    const person = await peopleRepo.insert(tx, practiceId, {
      kind: "user",
      fullName: input.fullName,
      initials: deriveInitials(input.fullName),
      roleTitle: null,
      office: null,
      email,
      defaultRateCents: 0,
      isAdmin: true,
      active: true,
      authUserId,
    });

    try {
      await auditRepo.insert(tx, firstAdminAuditRow(practiceId, person.id));
    } catch (err) {
      throw auditFailure(err);
    }
    return { practiceId, personId: person.id, email };
  });
}
