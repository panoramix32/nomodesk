// The practice module (SPEC §5): `GET /practice/summary`, the counts of the first-login screen "Το γραφείο σας είναι
// στημένο" (S-WEB-2). Counts only, no personal or matter content, so the read is not an audit row (SPEC §7).
import { PROBLEM_CODES, routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { problem } from "../../lib/problem.js";
import { defineRoute } from "../../lib/route.js";
import { requireAuth } from "./auth.js";
import { practiceRepo } from "./repo.js";

export default async function practiceRoutes(app: FastifyInstance): Promise<void> {
  defineRoute(app, routes.practiceSummary, async (request) => {
    const auth = requireAuth(request);
    const row = await practiceRepo.summary(app.db, auth.practiceId);
    if (!row) throw problem(404, PROBLEM_CODES.notFound);
    return {
      practice: { id: row.id, name: row.name, timezone: row.timezone },
      counts: { categories: row.categories, templates: row.templates, matters: row.matters, clients: row.clients },
    };
  });
}
