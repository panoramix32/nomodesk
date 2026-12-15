// The clients module, read side (SPEC §5, §7): `GET /clients` (every client with matter counts, for pickers; names of
// clients are personal data, so the list is recorded as a `view` of `clients`) and `GET /clients/:clientId` (the
// client card, a detail read, recorded as `read` `client`). The audit row is written after the query and before the
// answer; a failed insert fails the request with 500 and no client data (fail closed).
// Create, edit and the duplicate hint live in the sibling module clients-write (T-17, SPEC ADR-23).
import { PROBLEM_CODES, routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { auditEntryFor } from "../../lib/audit.js";
import { problem } from "../../lib/problem.js";
import { defineRoute } from "../../lib/route.js";
import { mattersRepo } from "../matters/repo.js";
import { requireAuth } from "../practice/auth.js";
import { loadClientCard } from "./reads.js";
import { buildClientList } from "./service.js";

export default async function clientsRoutes(app: FastifyInstance): Promise<void> {
  defineRoute(app, routes.clientsList, async (request) => {
    const auth = requireAuth(request);
    const rows = await mattersRepo.listClientsWithCounts(app.db, auth.practiceId);
    await app.audit.record(
      app.db,
      auditEntryFor(request, { action: "view", entityType: "clients", meta: { count: rows.length } }),
    );
    return buildClientList(rows);
  });

  defineRoute(app, routes.clientCard, async (request) => {
    const auth = requireAuth(request);
    // The business date of the card (and of its order) is read once, here, from the business clock.
    const card = await loadClientCard(app.db, auth.practiceId, request.params.clientId, app.clock.today());
    if (!card) throw problem(404, PROBLEM_CODES.notFound);
    await app.audit.record(
      app.db,
      auditEntryFor(request, {
        action: "read",
        entityType: "client",
        entityId: card.client.id,
        clientId: card.client.id,
        meta: { activeMatterCount: card.activeMatters.length, archivedMatterCount: card.archivedMatters.length },
      }),
    );
    return card;
  });
}
