// Data access of categories and procedure templates (SPEC §3, §4.4). Every query is scoped by practice_id. A template
// list is read in three queries (templates, their named dates, their steps), whatever the number of templates.
import { PROBLEM_CODES, type Template } from "@nomodesk/shared";
import { and, asc, eq, inArray, type SQL } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { categories, templateAnchors, templates, templateSteps } from "../../db/schema/index.js";
import { problem } from "../../lib/problem.js";
import { assembleTemplates, type CategoryRow, type TemplateRow } from "./service.js";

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
  const [anchors, steps] = await Promise.all([
    (db as Db)
      .select({
        id: templateAnchors.id,
        templateId: templateAnchors.templateId,
        label: templateAnchors.label,
        sortOrder: templateAnchors.sortOrder,
      })
      .from(templateAnchors)
      .where(and(eq(templateAnchors.practiceId, practiceId), inArray(templateAnchors.templateId, ids))),
    (db as Db)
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
      .where(and(eq(templateSteps.practiceId, practiceId), inArray(templateSteps.templateId, ids))),
  ]);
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
      .innerJoin(categories, and(eq(categories.id, templates.categoryId), eq(categories.practiceId, templates.practiceId)))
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
};
