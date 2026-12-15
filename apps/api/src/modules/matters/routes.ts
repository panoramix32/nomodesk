// The matters module, read side (SPEC §4.7, §5, §7): `GET /register` (Φάκελοι, an aggregate view, audited as `view`
// `register`) and `GET /matters/:matterId` (the matter page, a detail read, audited as `read` `matter` with its client
// and matter ids). Every user reads every matter of the practice (SPEC §6.1). The audit row is written after the
// query and before the answer; a failed insert fails the request with 500 and no data (fail closed).
// Open, edit, archive and named dates live in the sibling module matters-write (T-18, SPEC ADR-23).
import { PROBLEM_CODES, routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { auditEntryFor } from "../../lib/audit.js";
import { problem } from "../../lib/problem.js";
import { defineRoute } from "../../lib/route.js";
import { requireAuth } from "../practice/auth.js";
import { loadMatterPage, loadRegister } from "./reads.js";
import { registerLineCount } from "./service.js";

export default async function mattersRoutes(app: FastifyInstance): Promise<void> {
  defineRoute(app, routes.register, async (request) => {
    const auth = requireAuth(request);
    // The business date of the answer (and of its order and due counts) is read once, here, from the business clock.
    const register = await loadRegister(app.db, auth.practiceId, request.query, app.clock.today());
    await app.audit.record(
      app.db,
      auditEntryFor(request, {
        action: "view",
        entityType: "register",
        meta: { count: registerLineCount(register) },
      }),
    );
    return register;
  });

  defineRoute(app, routes.matterPage, async (request) => {
    const auth = requireAuth(request);
    const page = await loadMatterPage(app.db, auth.practiceId, request.params.matterId);
    if (!page) throw problem(404, PROBLEM_CODES.notFound);
    await app.audit.record(
      app.db,
      auditEntryFor(request, {
        action: "read",
        entityType: "matter",
        entityId: page.matter.id,
        clientId: page.client.id,
        matterId: page.matter.id,
      }),
    );
    return page;
  });
}
