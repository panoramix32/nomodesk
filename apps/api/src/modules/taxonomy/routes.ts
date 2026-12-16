// The taxonomy module (SPEC §4.4, §5, §7). Read side: `GET /categories` (active categories for pickers and the register
// index) and `GET /templates` (active templates with named dates and steps, optionally of one category). Reference data
// with no personal or matter content, so these reads are not audit rows (SPEC §7 lists detail reads and aggregate
// views). Every category answer carries `matterCount`, the matters of the practice in it, active and archived together
// (SPEC §5.5): one grouped statement for the list, 0 for a created category, the current count after an edit.
//
// Admin side (T-23): categories (create, rename, regroup, reorder, archive) and templates (create, replace, mark
// reviewed, archive). Every handler is admin only (default-deny hook plus `requireAdmin`), reads and writes through
// the caller's practice (anything of another practice is 404), and records one audit row in the write's transaction
// (`create` / `update` / `archive` / `review` on `category` or `template`, meta = field names and counts). An edit that
// changes nothing writes nothing and no row.
//
// Archiving never deletes: a matter keeps showing its category, and a matter opened from a template keeps its own
// steps; an archived category or template only leaves the pickers, and opening a matter with one is refused by the
// matters module (`category.archived`, `template.archived`). Replacing a template's steps rewrites the template's
// rows only: matters hold copies of their steps and named-date labels (SPEC §3) and are never touched.
import { PROBLEM_CODES, routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { withTransaction, type Tx } from "../../db/client.js";
import { auditEntryFor } from "../../lib/audit.js";
import { problem } from "../../lib/problem.js";
import { defineRoute } from "../../lib/route.js";
import { fieldConflict, fieldError, isUniqueViolation, requireAdmin } from "../people/guard.js";
import { peopleRepo } from "../people/repo.js";
import { requireAuth } from "../practice/auth.js";
import { taxonomyRepo } from "./repo.js";
import {
  buildCategoryPatch,
  categoryAuditAction,
  contentChanged,
  contentOfRequest,
  contentOfTemplate,
  nameTaken,
  templateChangedFields,
  toCategory,
  type TemplateContent,
} from "./service.js";

const CATEGORY_NAME_KEY = "categories_practice_name_key";
const TEMPLATE_NAME_KEY = "templates_practice_category_name_key";

export default async function taxonomyRoutes(app: FastifyInstance): Promise<void> {
  defineRoute(app, routes.categoriesList, async (request) => {
    const auth = requireAuth(request);
    const rows = await taxonomyRepo.listCategoriesCounted(app.db, auth.practiceId);
    return { categories: rows.map((row) => toCategory(row, row.matterCount)) };
  });

  defineRoute(app, routes.templatesList, async (request) => {
    const auth = requireAuth(request);
    const { categoryId } = request.query;
    // A category id of another practice (or none at all) is not found, rather than an empty list.
    if (categoryId && !(await taxonomyRepo.getCategory(app.db, auth.practiceId, categoryId))) {
      throw problem(404, PROBLEM_CODES.notFound);
    }
    const templates = await taxonomyRepo.listTemplates(app.db, auth.practiceId, categoryId ? { categoryId } : {});
    return { templates };
  });

  // --- Categories -----------------------------------------------------------------------------------------------------

  // A name equal to another category's (case, accents and final sigma ignored; archived ones included) is 409
  // `category.duplicate-name`; the unique index answers the same for two creates at once.
  defineRoute(app, routes.categoryCreate, async (request) => {
    const auth = requireAdmin(request);
    const body = request.body;
    return withTransaction(app.db, async (tx) => {
      if (nameTaken(body.name, await taxonomyRepo.categoryNames(tx, auth.practiceId))) {
        throw problem(409, PROBLEM_CODES.categoryDuplicateName);
      }
      const sortOrder = body.sortOrder ?? (await taxonomyRepo.nextCategorySortOrder(tx, auth.practiceId));
      const row = await duplicateAs409(() =>
        taxonomyRepo.insertCategory(tx, auth.practiceId, { name: body.name, groupName: body.groupName, sortOrder }),
      );
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "create",
          entityType: "category",
          entityId: row.id,
          meta: { fields: ["name", "groupName", "sortOrder"] },
        }),
      );
      // A category made in this transaction holds no matter yet.
      return toCategory(row, 0);
    });
  });

  defineRoute(app, routes.categoryUpdate, async (request) => {
    const auth = requireAdmin(request);
    const { categoryId } = request.params;
    return withTransaction(app.db, async (tx) => {
      const current = await taxonomyRepo.lockCategory(tx, auth.practiceId, categoryId);
      if (!current) throw problem(404, PROBLEM_CODES.notFound);
      const { set, fields } = buildCategoryPatch(current, request.body);
      if (fields.length === 0) {
        return toCategory(current, await taxonomyRepo.countMatters(tx, auth.practiceId, categoryId));
      }
      if (
        set.name !== undefined &&
        nameTaken(set.name, await taxonomyRepo.categoryNames(tx, auth.practiceId), categoryId)
      ) {
        throw problem(409, PROBLEM_CODES.categoryDuplicateName);
      }
      const row = await duplicateAs409(() => taxonomyRepo.updateCategory(tx, auth.practiceId, categoryId, set));
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: categoryAuditAction(set),
          entityType: "category",
          entityId: categoryId,
          meta: { fields },
        }),
      );
      // The current count, archived or not: archiving a category never moves or deletes its matters.
      return toCategory(row, await taxonomyRepo.countMatters(tx, auth.practiceId, categoryId));
    });
  });

  // --- Templates ------------------------------------------------------------------------------------------------------

  // The shape (at most 30 steps and 5 named dates, every step's named date declared, a person for `ownerMode =
  // person`, offsets 0..3650 in days or months) is the shared schema's: a violation is 400 before the handler runs.
  // Here: the category must be of the practice (404) and take new templates (400 `category.archived`), a named owner
  // must be an active person of the practice (400 `person.unknown`), and the name must be free in its category (409).
  defineRoute(app, routes.templateCreate, async (request) => {
    const auth = requireAdmin(request);
    const body = request.body;
    const content = contentOfRequest(body);
    return withTransaction(app.db, async (tx) => {
      await usableCategory(tx, auth.practiceId, body.categoryId);
      await assertOwners(tx, auth.practiceId, content);
      const sortOrder =
        body.sortOrder ?? (await taxonomyRepo.nextTemplateSortOrder(tx, auth.practiceId, body.categoryId));
      const templateId = await templateNameFree(() =>
        taxonomyRepo.insertTemplate(tx, auth.practiceId, { categoryId: body.categoryId, name: body.name, sortOrder }),
      );
      await taxonomyRepo.replaceContent(tx, auth.practiceId, templateId, content);
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "create",
          entityType: "template",
          entityId: templateId,
          meta: { fields: ["categoryId", "name", "sortOrder", "anchors", "steps"], ...counts(content) },
        }),
      );
      return taxonomyRepo.getTemplate(tx, auth.practiceId, templateId);
    });
  });

  // PUT replaces the whole template. A change of its named dates or steps clears the review mark (SPEC §4.4); a change
  // of name, category or order alone keeps it. An archived template is not edited (409 `template.archived`).
  defineRoute(app, routes.templateSave, async (request) => {
    const auth = requireAdmin(request);
    const { templateId } = request.params;
    const body = request.body;
    const next = contentOfRequest(body);
    return withTransaction(app.db, async (tx) => {
      const row = await taxonomyRepo.lockTemplate(tx, auth.practiceId, templateId);
      if (!row) throw problem(404, PROBLEM_CODES.notFound);
      if (row.archived) throw problem(409, PROBLEM_CODES.templateArchived);
      const current = await taxonomyRepo.getTemplate(tx, auth.practiceId, templateId);
      const fields = templateChangedFields(current, body, next);
      if (fields.length === 0) return current;
      if (body.categoryId !== current.categoryId) await usableCategory(tx, auth.practiceId, body.categoryId);
      await assertOwners(tx, auth.practiceId, next);
      const stepsChanged = contentChanged(contentOfTemplate(current), next);
      await templateNameFree(() =>
        taxonomyRepo.updateTemplate(tx, auth.practiceId, templateId, {
          categoryId: body.categoryId,
          name: body.name,
          ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
          ...(stepsChanged ? { reviewedAt: null, reviewedBy: null } : {}),
        }),
      );
      if (stepsChanged) await taxonomyRepo.replaceContent(tx, auth.practiceId, templateId, next);
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "update",
          entityType: "template",
          entityId: templateId,
          meta: { fields, ...counts(next) },
        }),
      );
      return taxonomyRepo.getTemplate(tx, auth.practiceId, templateId);
    });
  });

  // The review mark: the reviewer and the database time; marking again records the newer review.
  defineRoute(app, routes.templateReview, async (request) => {
    const auth = requireAdmin(request);
    const { templateId } = request.params;
    return withTransaction(app.db, async (tx) => {
      const row = await taxonomyRepo.lockTemplate(tx, auth.practiceId, templateId);
      if (!row) throw problem(404, PROBLEM_CODES.notFound);
      if (row.archived) throw problem(409, PROBLEM_CODES.templateArchived);
      await taxonomyRepo.markReviewed(tx, auth.practiceId, templateId, auth.personId);
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "review",
          entityType: "template",
          entityId: templateId,
          meta: { fields: ["reviewedAt", "reviewedBy"] },
        }),
      );
      return taxonomyRepo.getTemplate(tx, auth.practiceId, templateId);
    });
  });

  // DELETE archives (204). Archiving an archived template changes nothing and writes no row.
  defineRoute(app, routes.templateArchive, async (request) => {
    const auth = requireAdmin(request);
    const { templateId } = request.params;
    await withTransaction(app.db, async (tx) => {
      const row = await taxonomyRepo.lockTemplate(tx, auth.practiceId, templateId);
      if (!row) throw problem(404, PROBLEM_CODES.notFound);
      if (row.archived) return;
      await taxonomyRepo.updateTemplate(tx, auth.practiceId, templateId, { archived: true });
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "archive",
          entityType: "template",
          entityId: templateId,
          meta: { fields: ["archived"] },
        }),
      );
    });
  });
}

/** A category of the practice that takes new templates: 404 outside the practice, 400 when archived. */
async function usableCategory(tx: Tx, practiceId: string, categoryId: string): Promise<void> {
  const category = await taxonomyRepo.getCategory(tx, practiceId, categoryId);
  if (!category) throw problem(404, PROBLEM_CODES.notFound);
  if (category.archived) throw fieldError("categoryId", PROBLEM_CODES.categoryArchived);
}

/** Every named owner is an active person of the practice; otherwise 400 `person.unknown` on that step. */
async function assertOwners(tx: Tx, practiceId: string, content: TemplateContent): Promise<void> {
  for (const [index, step] of content.steps.entries()) {
    if (step.ownerPersonId === null) continue;
    const person = await peopleRepo.getById(tx, practiceId, step.ownerPersonId);
    if (!person || !person.active) throw fieldError(`steps.${index}.ownerPersonId`, PROBLEM_CODES.personUnknown);
  }
}

/** Counts of the meta: never a title, label or note. */
function counts(content: TemplateContent): { anchorCount: number; stepCount: number } {
  return { anchorCount: content.anchors.length, stepCount: content.steps.length };
}

/** Runs a category insert or update; a unique violation on the category name is 409 `category.duplicate-name`. */
async function duplicateAs409<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isUniqueViolation(error, [CATEGORY_NAME_KEY])) throw problem(409, PROBLEM_CODES.categoryDuplicateName);
    throw error;
  }
}

/** Runs a template insert or update; a name already used in the category is 409 naming the `name` field. */
async function templateNameFree<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isUniqueViolation(error, [TEMPLATE_NAME_KEY])) throw fieldConflict("name", PROBLEM_CODES.templateDuplicateName);
    throw error;
  }
}
