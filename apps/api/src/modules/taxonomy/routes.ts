// The taxonomy module, read side (SPEC §5): `GET /categories` (active categories for pickers and the register index)
// and `GET /templates` (active templates with named dates and steps, optionally of one category). Reference data with
// no personal or matter content, so these reads are not audit rows (SPEC §7 lists detail reads and aggregate views).
// Admin writes arrive with T-23 in this module.
import { PROBLEM_CODES, routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { problem } from "../../lib/problem.js";
import { defineRoute } from "../../lib/route.js";
import { requireAuth } from "../practice/auth.js";
import { taxonomyRepo } from "./repo.js";
import { toCategory } from "./service.js";

export default async function taxonomyRoutes(app: FastifyInstance): Promise<void> {
  defineRoute(app, routes.categoriesList, async (request) => {
    const auth = requireAuth(request);
    const rows = await taxonomyRepo.listCategories(app.db, auth.practiceId);
    return { categories: rows.map(toCategory) };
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
}
