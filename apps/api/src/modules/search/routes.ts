// The search module (SPEC §4.7, §5, §7): `GET /lookup`, the palette's search over clients (name, short name) and matters
// (code, title, client, category), or its "recent" lists for an empty query. It is an aggregate view, so one `view`
// audit row (entity `lookup`) is written before the answer; a failed insert fails the request with 500 and no data. The
// row's meta holds the length of the query and the counts of the answer, never the text.
import { routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { auditEntryFor } from "../../lib/audit.js";
import { defineRoute } from "../../lib/route.js";
import { requireAuth } from "../practice/auth.js";
import { loadLookup } from "./reads.js";
import { assertSingleLineText } from "./text.js";

export default async function searchRoutes(app: FastifyInstance): Promise<void> {
  defineRoute(app, routes.lookup, async (request) => {
    const auth = requireAuth(request);
    const text = request.query.q;
    // A control character or a lone surrogate is a 400 before the database is asked; the text is never echoed or logged.
    assertSingleLineText({ q: text });
    // The business date is read once, here, from the business clock.
    const answer = await loadLookup(app.db, auth.practiceId, text, app.clock.today());
    await app.audit.record(
      app.db,
      auditEntryFor(request, {
        action: "view",
        entityType: "lookup",
        meta: { length: text.length, clientCount: answer.clients.length, matterCount: answer.matters.length },
      }),
    );
    return answer;
  });
}
