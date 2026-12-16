// `--reset`: deletes the business rows (and the logins) so the seed can run again. It never touches `audit_log`
// (append-only by trigger: the trail of a reset stays) and keeps the practice row. Plain DELETEs in foreign-key order,
// never TRUNCATE, so no trigger is bypassed.
import { sql } from "drizzle-orm";
import type { Db, Tx } from "../db/client.js";

/** Business tables in the order they can be emptied (children before parents). `audit_log` and `practices` are absent on purpose. */
export const RESET_TABLES = [
  "payments",
  "invoices",
  "attachments",
  // Stored Idempotency-Key answers (SPEC §4.2): they would go with their entries (cascade); listed so a reset leaves none.
  "idempotency_keys",
  "event_links",
  "events",
  "actions",
  "chains",
  "matter_anchor_dates",
  "matter_people",
  "matters",
  "matter_counters",
  "clients",
  "template_steps",
  "template_anchors",
  "templates",
  "categories",
  "calendar_feeds",
  "people",
  "auth_session",
  "auth_account",
  "auth_verification",
  "auth_user",
] as const;

export async function resetBusinessData(tx: Db | Tx): Promise<void> {
  for (const table of RESET_TABLES) {
    await tx.execute(sql`delete from ${sql.identifier(table)}`);
  }
}
