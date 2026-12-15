// Data access of the practice and its ready-screen summary (SPEC §3, §4.11, S-WEB-2). One query, scoped by practice_id
// in every subquery and join.
import { and, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db, Tx } from "../../db/client.js";
import { categories, clients, matters, practices, templates } from "../../db/schema/index.js";

export interface PracticeSummaryRow {
  id: string;
  name: string;
  timezone: string;
  categories: number;
  templates: number;
  matters: number;
  activeMatters: number;
  archivedMatters: number;
  clients: number;
  categoryNames: string[];
  templateNames: string[];
}

/** The category of a template, as a second reference to `categories` inside the template-names subquery. */
const templateCategory = alias(categories, "template_category");

export const practiceRepo = {
  /**
   * The practice with its counts: active categories, active templates, every matter (active and archived, and each
   * status apart) and every client; and the names of the categories and templates that are not archived, in the order
   * of `GET /categories` (sort order, name, id) and `GET /templates` (category sort order and name, then the template's
   * sort order, name, id). Null when the practice does not exist.
   */
  async summary(db: Db | Tx, practiceId: string): Promise<PracticeSummaryRow | null> {
    const activeCategories = and(eq(categories.practiceId, practiceId), eq(categories.archived, false));
    const activeTemplates = and(eq(templates.practiceId, practiceId), eq(templates.archived, false));
    // The two name lists are subqueries built with the query builder, so every column is qualified by its own table.
    const categoryNames = (db as Db)
      .select({
        names: sql`coalesce(array_agg(${categories.name} order by ${categories.sortOrder}, ${categories.name}, ${categories.id}), '{}')`,
      })
      .from(categories)
      .where(activeCategories);
    const templateNames = (db as Db)
      .select({
        names: sql`coalesce(array_agg(${templates.name} order by ${templateCategory.sortOrder}, ${templateCategory.name}, ${
          templates.sortOrder
        }, ${templates.name}, ${templates.id}), '{}')`,
      })
      .from(templates)
      .innerJoin(
        templateCategory,
        and(eq(templateCategory.id, templates.categoryId), eq(templateCategory.practiceId, templates.practiceId)),
      )
      .where(activeTemplates);
    const rows = await (db as Db)
      .select({
        id: practices.id,
        name: practices.name,
        timezone: practices.timezone,
        categories: sql<number>`(select count(*) from ${categories} where ${activeCategories})::int`,
        templates: sql<number>`(select count(*) from ${templates} where ${activeTemplates})::int`,
        matters: sql<number>`(select count(*) from ${matters} where ${eq(matters.practiceId, practiceId)})::int`,
        activeMatters: sql<number>`(select count(*) from ${matters} where ${and(
          eq(matters.practiceId, practiceId),
          eq(matters.status, "active"),
        )})::int`,
        archivedMatters: sql<number>`(select count(*) from ${matters} where ${and(
          eq(matters.practiceId, practiceId),
          eq(matters.status, "archived"),
        )})::int`,
        clients: sql<number>`(select count(*) from ${clients} where ${eq(clients.practiceId, practiceId)})::int`,
        categoryNames: sql<string[]>`(${categoryNames})`,
        templateNames: sql<string[]>`(${templateNames})`,
      })
      .from(practices)
      .where(eq(practices.id, practiceId))
      .limit(1);
    return rows[0] ?? null;
  },
};
