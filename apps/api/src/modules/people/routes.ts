// The people module, read side (SPEC §5): `GET /people`, the active users and external associates for the owner,
// author and people pickers. The list carries names and emails (PII class I), so reading it is recorded as a view.
// Admin writes and the last-admin guard arrive with T-23 in this module.
import { routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { auditEntryFor } from "../../lib/audit.js";
import { defineRoute } from "../../lib/route.js";
import { requireAuth } from "../practice/auth.js";
import { peopleRepo } from "./repo.js";
import { toPerson } from "./service.js";

export default async function peopleRoutes(app: FastifyInstance): Promise<void> {
  defineRoute(app, routes.peopleList, async (request) => {
    const auth = requireAuth(request);
    const rows = await peopleRepo.listActive(app.db, auth.practiceId);
    await app.audit.record(
      app.db,
      auditEntryFor(request, { action: "view", entityType: "people", meta: { count: rows.length } }),
    );
    return { people: rows.map(toPerson) };
  });
}
