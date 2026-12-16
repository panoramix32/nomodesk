// Data access of categories and procedure templates (SPEC §3, §4.4). Every query is scoped by practice_id. A template
// list is read in three queries (templates, their named dates, their steps), whatever the number of templates.
import { PROBLEM_CODES, type Template } from "@nomodesk/shared";
import { and, asc, count, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { categories, matters, templateAnchors, templates, templateSteps } from "../../db/schema/index.js";
import { problem } from "../../lib/problem.js";
import {
  assembleTemplates,
  type CategoryRow,
  type CategorySet,
  type CountedCategoryRow,
  type TemplateContent,
  type TemplateRow,
} from "./service.js";

export type TemplateSet = Partial<
  Pick<TemplateRow, "categoryId" | "name" | "sortOrder" | "reviewedAt" | "reviewedBy" | "archived">
>;

const categoryColumns = {
  id: categories.id,
  name: categories.name,
  groupName: categories.groupName,
  sortOrder: categories.sortOrder,
  archived: categories.archived,
};

const templateColumns = {
  id: templates.id,
  categoryId: templates.categoryId,
  name: templates.name,
  sortOrder: templates.sortOrder,
  reviewedAt: templates.reviewedAt,
  reviewedBy: templates.reviewedBy,
  archived: templates.archived,
};

/** Named dates and steps of the given templates, then the assembled templates (two queries). */
async function withAnchorsAndSteps(db: Db | Tx, practiceId: string, rows: TemplateRow[]): Promise<Template[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  // One query after the other: inside a transaction both run on the same client, which takes one query at a time.
  const anchors = await (db as Db)
    .select({
      id: templateAnchors.id,
      templateId: templateAnchors.templateId,
      label: templateAnchors.label,
      sortOrder: templateAnchors.sortOrder,
    })
    .from(templateAnchors)
    .where(and(eq(templateAnchors.practiceId, practiceId), inArray(templateAnchors.templateId, ids)));
  const steps = await (db as Db)
    .select({
      id: templateSteps.id,
      templateId: templateSteps.templateId,
      position: templateSteps.position,
      title: templateSteps.title,
      howNote: templateSteps.howNote,
      anchorId: templateSteps.anchorId,
      offsetValue: templateSteps.offsetValue,
      offsetUnit: templateSteps.offsetUnit,
      ownerMode: templateSteps.ownerMode,
      ownerPersonId: templateSteps.ownerPersonId,
      isDeadline: templateSteps.isDeadline,
    })
    .from(templateSteps)
    .where(and(eq(templateSteps.practiceId, practiceId), inArray(templateSteps.templateId, ids)));
  return assembleTemplates(rows, anchors, steps);
}

export const taxonomyRepo = {
  /** Categories by sort order, then name; archived ones only when asked. */
  async listCategories(
    db: Db | Tx,
    practiceId: string,
    options: { includeArchived?: boolean } = {},
  ): Promise<CategoryRow[]> {
    const conditions: SQL[] = [eq(categories.practiceId, practiceId)];
    if (!options.includeArchived) conditions.push(eq(categories.archived, false));
    return (db as Db)
      .select(categoryColumns)
      .from(categories)
      .where(and(...conditions))
      .orderBy(asc(categories.sortOrder), asc(categories.name), asc(categories.id));
  },

  /**
   * The categories of `GET /categories` (not archived; by sort order, then name) with the number of matters of the
   * practice in each, active and archived together (SPEC §5.5). One grouped statement for the whole list: the join to
   * the matters is scoped by `practice_id` as well as by the category, so a matter of another practice never counts.
   */
  async listCategoriesCounted(db: Db | Tx, practiceId: string): Promise<CountedCategoryRow[]> {
    return (db as Db)
      .select({ ...categoryColumns, matterCount: count(matters.id) })
      .from(categories)
      .leftJoin(matters, and(eq(matters.categoryId, categories.id), eq(matters.practiceId, categories.practiceId)))
      .where(and(eq(categories.practiceId, practiceId), eq(categories.archived, false)))
      .groupBy(categories.id)
      .orderBy(asc(categories.sortOrder), asc(categories.name), asc(categories.id));
  },

  /** The number of matters of the practice in one category, active and archived together. */
  async countMatters(db: Db | Tx, practiceId: string, categoryId: string): Promise<number> {
    const rows = await (db as Db)
      .select({ n: count(matters.id) })
      .from(matters)
      .where(and(eq(matters.practiceId, practiceId), eq(matters.categoryId, categoryId)));
    return rows[0]?.n ?? 0;
  },

  /** One category of the practice (archived or not), or null. */
  async getCategory(db: Db | Tx, practiceId: string, categoryId: string): Promise<CategoryRow | null> {
    const rows = await (db as Db)
      .select(categoryColumns)
      .from(categories)
      .where(and(eq(categories.practiceId, practiceId), eq(categories.id, categoryId)))
      .limit(1);
    return rows[0] ?? null;
  },

  /** Templates that are not archived, optionally of one category, with their named dates and steps. */
  async listTemplates(db: Db | Tx, practiceId: string, options: { categoryId?: string } = {}): Promise<Template[]> {
    const conditions: SQL[] = [eq(templates.practiceId, practiceId), eq(templates.archived, false)];
    if (options.categoryId) conditions.push(eq(templates.categoryId, options.categoryId));
    // Ordered as the categories are (sort order, name), then by the template's own sort order and name.
    const rows = await (db as Db)
      .select(templateColumns)
      .from(templates)
      .innerJoin(
        categories,
        and(eq(categories.id, templates.categoryId), eq(categories.practiceId, templates.practiceId)),
      )
      .where(and(...conditions))
      .orderBy(
        asc(categories.sortOrder),
        asc(categories.name),
        asc(templates.sortOrder),
        asc(templates.name),
        asc(templates.id),
      );
    return withAnchorsAndSteps(db, practiceId, rows);
  },

  /**
   * One template of the practice with its named dates and steps, archived or not (the caller decides whether an
   * archived template may be used). An unknown id, or one of another practice, answers 404.
   */
  async getTemplate(db: Db | Tx, practiceId: string, templateId: string): Promise<Template> {
    const rows = await (db as Db)
      .select(templateColumns)
      .from(templates)
      .where(and(eq(templates.practiceId, practiceId), eq(templates.id, templateId)))
      .limit(1);
    if (rows.length === 0) throw problem(404, PROBLEM_CODES.notFound);
    const [template] = await withAnchorsAndSteps(db, practiceId, rows);
    return template as Template;
  },

  // --- Admin writes (T-23) --------------------------------------------------------------------------------------------

  /** Id and name of every category of the practice, archived included (the duplicate-name check). */
  async categoryNames(db: Db | Tx, practiceId: string): Promise<{ id: string; name: string }[]> {
    return (db as Db)
      .select({ id: categories.id, name: categories.name })
      .from(categories)
      .where(eq(categories.practiceId, practiceId));
  },

  /** The sort order after the last category of the practice. */
  async nextCategorySortOrder(tx: Tx, practiceId: string): Promise<number> {
    const rows = await tx
      .select({ next: sql<number>`coalesce(max(${categories.sortOrder}), 0) + 1`.mapWith(Number) })
      .from(categories)
      .where(eq(categories.practiceId, practiceId));
    return rows[0]?.next ?? 1;
  },

  async insertCategory(
    tx: Tx,
    practiceId: string,
    values: { name: string; groupName: string; sortOrder: number },
  ): Promise<CategoryRow> {
    const rows = await tx
      .insert(categories)
      .values({ ...values, practiceId })
      .returning(categoryColumns);
    return rows[0] as CategoryRow;
  },

  /** One category of the practice, locked `for update` until the transaction ends, or null. */
  async lockCategory(tx: Tx, practiceId: string, categoryId: string): Promise<CategoryRow | null> {
    const rows = await tx
      .select(categoryColumns)
      .from(categories)
      .where(and(eq(categories.practiceId, practiceId), eq(categories.id, categoryId)))
      .limit(1)
      .for("update");
    return rows[0] ?? null;
  },

  async updateCategory(tx: Tx, practiceId: string, categoryId: string, set: CategorySet): Promise<CategoryRow> {
    const rows = await tx
      .update(categories)
      .set(set)
      .where(and(eq(categories.practiceId, practiceId), eq(categories.id, categoryId)))
      .returning(categoryColumns);
    return rows[0] as CategoryRow;
  },

  /** The template row of the practice, locked `for update` until the transaction ends, or null. */
  async lockTemplate(tx: Tx, practiceId: string, templateId: string): Promise<TemplateRow | null> {
    const rows = await tx
      .select(templateColumns)
      .from(templates)
      .where(and(eq(templates.practiceId, practiceId), eq(templates.id, templateId)))
      .limit(1)
      .for("update");
    return rows[0] ?? null;
  },

  /** The sort order after the last template of a category. */
  async nextTemplateSortOrder(tx: Tx, practiceId: string, categoryId: string): Promise<number> {
    const rows = await tx
      .select({ next: sql<number>`coalesce(max(${templates.sortOrder}), 0) + 1`.mapWith(Number) })
      .from(templates)
      .where(and(eq(templates.practiceId, practiceId), eq(templates.categoryId, categoryId)));
    return rows[0]?.next ?? 1;
  },

  async insertTemplate(
    tx: Tx,
    practiceId: string,
    values: { categoryId: string; name: string; sortOrder: number },
  ): Promise<string> {
    const rows = await tx
      .insert(templates)
      .values({ ...values, practiceId })
      .returning({ id: templates.id });
    return (rows[0] as { id: string }).id;
  },

  /** Name, category, order, review mark or archive flag of a template; `updated_at` follows. */
  async updateTemplate(tx: Tx, practiceId: string, templateId: string, set: TemplateSet): Promise<void> {
    await tx
      .update(templates)
      .set({ ...set, updatedAt: sql`now()` })
      .where(and(eq(templates.practiceId, practiceId), eq(templates.id, templateId)));
  },

  /** Marks the template reviewed by `personId` now (database clock). */
  async markReviewed(tx: Tx, practiceId: string, templateId: string, personId: string): Promise<void> {
    await tx
      .update(templates)
      .set({ reviewedAt: sql`now()`, reviewedBy: personId, updatedAt: sql`now()` })
      .where(and(eq(templates.practiceId, practiceId), eq(templates.id, templateId)));
  },

  /**
   * Replaces the named dates and steps of a template: the old steps go first (they reference the named dates), then
   * the old named dates, then the new ones in order, then the new steps at positions 1..n. Matters opened from the
   * template hold their own copies (steps, named-date labels) and are not touched.
   */
  async replaceContent(tx: Tx, practiceId: string, templateId: string, content: TemplateContent): Promise<void> {
    await tx
      .delete(templateSteps)
      .where(and(eq(templateSteps.practiceId, practiceId), eq(templateSteps.templateId, templateId)));
    await tx
      .delete(templateAnchors)
      .where(and(eq(templateAnchors.practiceId, practiceId), eq(templateAnchors.templateId, templateId)));
    const anchorIds = new Map<string, string>();
    if (content.anchors.length > 0) {
      const inserted = await tx
        .insert(templateAnchors)
        .values(content.anchors.map((label, i) => ({ practiceId, templateId, label, sortOrder: i + 1 })))
        .returning({ id: templateAnchors.id, label: templateAnchors.label });
      for (const row of inserted) anchorIds.set(row.label, row.id);
    }
    if (content.steps.length > 0) {
      await tx.insert(templateSteps).values(
        content.steps.map((s, i) => ({
          practiceId,
          templateId,
          position: i + 1,
          title: s.title,
          howNote: s.howNote,
          anchorId: s.anchorLabel === null ? null : (anchorIds.get(s.anchorLabel) ?? null),
          offsetValue: s.offsetValue,
          offsetUnit: s.offsetUnit,
          ownerMode: s.ownerMode,
          ownerPersonId: s.ownerPersonId,
          isDeadline: s.isDeadline,
        })),
      );
    }
  },
};
