// Data access of the practice and its ready-screen counts (SPEC §3, S-WEB-2). One query, scoped by practice_id.
import { and, eq, sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { categories, clients, matters, practices, templates } from "../../db/schema/index.js";

export interface PracticeSummaryRow {
  id: string;
  name: string;
  timezone: string;
  categories: number;
  templates: number;
  matters: number;
  clients: number;
}

export const practiceRepo = {
  /**
   * The practice with its counts: active categories, active templates, every matter (active and archived) and every
   * client. Null when the practice does not exist.
   */
  async summary(db: Db | Tx, practiceId: string): Promise<PracticeSummaryRow | null> {
    const rows = await (db as Db)
      .select({
        id: practices.id,
        name: practices.name,
        timezone: practices.timezone,
        categories: sql<number>`(select count(*) from ${categories} where ${and(
          eq(categories.practiceId, practiceId),
          eq(categories.archived, false),
        )})::int`,
        templates: sql<number>`(select count(*) from ${templates} where ${and(
          eq(templates.practiceId, practiceId),
          eq(templates.archived, false),
        )})::int`,
        matters: sql<number>`(select count(*) from ${matters} where ${eq(matters.practiceId, practiceId)})::int`,
        clients: sql<number>`(select count(*) from ${clients} where ${eq(clients.practiceId, practiceId)})::int`,
      })
      .from(practices)
      .where(eq(practices.id, practiceId))
      .limit(1);
    return rows[0] ?? null;
  },
};
