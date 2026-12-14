// The person behind a login (SPEC §6): a login opens the app only through an active person of kind `user`. Also the
// `/me` read and the ready-screen flag.
import { and, asc, eq, isNull } from "drizzle-orm";
import type { MeResponse } from "@nomodesk/shared";
import type { Db, Tx } from "../../db/client.js";
import { people } from "../../db/schema/people.js";
import { practices } from "../../db/schema/practices.js";

export interface LoginPerson {
  personId: string;
  practiceId: string;
  isAdmin: boolean;
}

/** The active person linked to the auth user, or null (no person, or `active = false`). */
export async function activePersonOfLogin(db: Db | Tx, authUserId: string): Promise<LoginPerson | null> {
  const rows = await db
    .select({ personId: people.id, practiceId: people.practiceId, isAdmin: people.isAdmin })
    .from(people)
    .where(and(eq(people.authUserId, authUserId), eq(people.active, true)))
    .limit(1);
  return rows[0] ?? null;
}

/** The practice a failed sign-in is recorded against (v1 runs one practice, ADR-1); null on an empty database. */
export async function defaultPracticeId(db: Db | Tx): Promise<string | null> {
  const rows = await db.select({ id: practices.id }).from(practices).orderBy(asc(practices.createdAt)).limit(1);
  return rows[0]?.id ?? null;
}

/** `GET /me`: the person, the practice and whether the ready screen is still due; null when the person is gone. */
export async function readMe(db: Db | Tx, personId: string): Promise<MeResponse | null> {
  const rows = await db
    .select({ person: people, practice: practices })
    .from(people)
    .innerJoin(practices, eq(practices.id, people.practiceId))
    .where(eq(people.id, personId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const p = row.person;
  return {
    person: {
      id: p.id,
      kind: p.kind,
      fullName: p.fullName,
      initials: p.initials,
      roleTitle: p.roleTitle,
      office: p.office,
      email: p.email,
      defaultRateCents: p.defaultRateCents,
      isAdmin: p.isAdmin,
      active: p.active,
    },
    practice: { id: row.practice.id, name: row.practice.name, timezone: row.practice.timezone },
    firstLogin: p.readySeenAt === null,
  };
}

/** Records that the ready screen was seen; true when this call set the flag (false when it was already set). */
export async function markReadySeen(db: Db | Tx, personId: string, at: Date): Promise<boolean> {
  const rows = await db
    .update(people)
    .set({ readySeenAt: at })
    .where(and(eq(people.id, personId), isNull(people.readySeenAt)))
    .returning({ id: people.id });
  return rows.length > 0;
}
