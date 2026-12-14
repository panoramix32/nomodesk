// The events module, read side (SPEC §4.3, §5, §7): `GET /matters/:matterId/events`, the matter timeline newest first
// with cursor paging (default 50, at most 100). A detail read: one `read` audit row (entity `timeline`, the matter and
// its client) is written after the query and before the answer; a failed insert fails the request with 500. Every user
// reads every matter of the practice (SPEC §6.1). Create, edit, delete and links arrive with T-15 in this module.
import { PROBLEM_CODES, routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { auditEntryFor } from "../../lib/audit.js";
import { problem } from "../../lib/problem.js";
import { defineRoute } from "../../lib/route.js";
import { mattersRepo } from "../matters/repo.js";
import { requireAuth } from "../practice/auth.js";
import { decodeTimelineCursor } from "./cursor.js";
import { eventsRepo } from "./repo.js";
import { buildTimelinePage } from "./service.js";

export default async function eventsRoutes(app: FastifyInstance): Promise<void> {
  defineRoute(app, routes.timeline, async (request) => {
    const auth = requireAuth(request);
    const { matterId } = request.params;
    const { limit } = request.query;
    const after = request.query.cursor === undefined ? undefined : decodeTimelineCursor(request.query.cursor);

    const matter = await mattersRepo.getById(app.db, auth.practiceId, matterId);
    if (!matter) throw problem(404, PROBLEM_CODES.notFound);

    const rows = await eventsRepo.listTimeline(app.db, auth.practiceId, matterId, { ...(after ? { after } : {}), limit: limit + 1 });
    const ids = rows.slice(0, limit).map((r) => r.id);
    const [links, files] = await Promise.all([
      eventsRepo.listLinks(app.db, auth.practiceId, ids),
      eventsRepo.listAttachments(app.db, auth.practiceId, ids),
    ]);
    const page = buildTimelinePage(rows, links, files, limit);

    await app.audit.record(
      app.db,
      auditEntryFor(request, {
        action: "read",
        entityType: "timeline",
        entityId: matterId,
        clientId: matter.clientId,
        matterId,
        meta: { count: page.events.length },
      }),
    );
    return page;
  });
}
