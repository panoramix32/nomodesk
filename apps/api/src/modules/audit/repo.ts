// Data access of the audit log (SPEC §3, §7). Every query is scoped by practice_id. The only write is an INSERT (the
// recorder) and the retention DELETE, which compares against the database's now(), never an application clock: the
// immutability triggers of the migration measure age the same way (SPEC §2.3, §2.5, ADR-15).
import { BUSINESS_TIME_ZONE } from "@nomodesk/shared";
import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { auditLog, people } from "../../db/schema/index.js";
import type { AuditCursor } from "./cursor.js";

export type AuditRow = typeof auditLog.$inferSelect;
export type NewAuditRow = typeof auditLog.$inferInsert;

/** A row of the viewer: the stored columns, the actor's name and `at` at full (microsecond) precision for the cursor. */
export interface AuditListRow extends AuditRow {
  actorName: string | null;
  atMicro: string;
}

export interface AuditListFilter {
  practiceId: string;
  clientId?: string;
  actorId?: string;
  /** Civil date `YYYY-MM-DD` in Europe/Athens, inclusive. */
  from?: string;
  /** Civil date `YYYY-MM-DD` in Europe/Athens, inclusive. */
  to?: string;
  /** Rows strictly older than this position (newest-first order). */
  after?: AuditCursor;
  limit: number;
}

/** `at` in UTC with six fractional digits, the precision Postgres keeps. */
const atMicro = sql<string>`to_char(${auditLog.at} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

function listConditions(filter: AuditListFilter): SQL[] {
  const conditions: SQL[] = [eq(auditLog.practiceId, filter.practiceId)];
  if (filter.clientId) conditions.push(eq(auditLog.clientId, filter.clientId));
  if (filter.actorId) conditions.push(eq(auditLog.actorPersonId, filter.actorId));
  if (filter.from) {
    conditions.push(sql`${auditLog.at} >= ((${filter.from})::date)::timestamp at time zone ${BUSINESS_TIME_ZONE}`);
  }
  if (filter.to) {
    conditions.push(sql`${auditLog.at} < ((${filter.to})::date + 1)::timestamp at time zone ${BUSINESS_TIME_ZONE}`);
  }
  if (filter.after) {
    conditions.push(
      sql`(${auditLog.at}, ${auditLog.id}) < ((${filter.after.at})::timestamptz, (${filter.after.id})::uuid)`,
    );
  }
  return conditions;
}

export const auditRepo = {
  /** Inserts one row in the given connection or transaction; errors propagate (fail closed). */
  async insert(db: Db | Tx, row: NewAuditRow): Promise<void> {
    await (db as Db).insert(auditLog).values(row);
  },

  /** Newest first, ties broken by id; at most `limit` rows. The actor's name comes from the same practice only. */
  async list(db: Db | Tx, filter: AuditListFilter): Promise<AuditListRow[]> {
    const rows = await (db as Db)
      .select({ row: auditLog, actorName: people.fullName, atMicro })
      .from(auditLog)
      .leftJoin(people, and(eq(people.id, auditLog.actorPersonId), eq(people.practiceId, auditLog.practiceId)))
      .where(and(...listConditions(filter)))
      .orderBy(desc(auditLog.at), desc(auditLog.id))
      .limit(filter.limit);
    return rows.map(({ row, actorName, atMicro: micro }) => ({ ...row, actorName, atMicro: micro }));
  },

  /** Every row about one client, newest first (client export, SPEC §11.2). */
  async listForClient(db: Db | Tx, practiceId: string, clientId: string): Promise<AuditRow[]> {
    return (db as Db)
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.practiceId, practiceId), eq(auditLog.clientId, clientId)))
      .orderBy(desc(auditLog.at), desc(auditLog.id));
  },

  /** Every row one person caused, newest first (own-data export, SPEC §11.2). */
  async listForActor(db: Db | Tx, practiceId: string, personId: string): Promise<AuditRow[]> {
    return (db as Db)
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.practiceId, practiceId), eq(auditLog.actorPersonId, personId)))
      .orderBy(desc(auditLog.at), desc(auditLog.id));
  },

  /** Deletes the rows older than the database's now() minus `months`; returns how many. */
  async deleteOlderThanMonths(db: Db | Tx, months: number): Promise<number> {
    const result = await (db as Db).execute(
      sql`delete from ${auditLog} where ${auditLog.at} < now() - make_interval(months => ${months}::int)`,
    );
    return result.rowCount ?? 0;
  },
};
