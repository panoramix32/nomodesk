// The clients-write module (SPEC §4.7, §5.2, §7, ADR-23): `POST /clients`, `PATCH /clients/:clientId` and
// `GET /clients/duplicates`; the read side is the clients module.
//
// A create or an edit runs in one transaction with its audit row (`create` / `update` of entity `client`, meta = field
// names only); a failing audit insert rolls the write back and answers 500. An edit locks the client row first, so two
// edits of one client run one after the other and each audit row lists what that edit really changed; an edit that
// changes nothing writes nothing and no row (SPEC §4.1). A client of another practice answers 404 like an unknown one.
// A control character or a lone surrogate in a text field is refused by the contract schemas (shared `textFault`) with
// 400 `errors: [{ path, code }]` before a handler runs, so nothing here reads such a text.
//
// Duplicates. SPEC §4.7 makes the check a hint that "never blocks saving": nothing here refuses a create or an edit for
// a repeated name or ΑΦΜ, so there is nothing for two parallel creates to race on (each is its own row and its own audit
// row). The hint itself is a `view` of `client_duplicates`, recorded like the other lists that carry client names, with
// the length of the typed name and the number of hits, never the name.
import { DUPLICATE_MIN_CHARS, PROBLEM_CODES, routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { withTransaction } from "../../db/client.js";
import { auditEntryFor } from "../../lib/audit.js";
import { problem } from "../../lib/problem.js";
import { defineRoute } from "../../lib/route.js";
import { toClient } from "../clients/service.js";
import { requireAuth } from "../practice/auth.js";
import { searchQuery } from "../search/text.js";
import { clientsWriteRepo } from "./repo.js";
import { buildDuplicates, buildNewClient, buildPatch, duplicateWords, filledFields } from "./service.js";

export default async function clientsWriteRoutes(app: FastifyInstance): Promise<void> {
  defineRoute(app, routes.clientCreate, async (request) => {
    const auth = requireAuth(request);
    // The business year of `clientSince` comes from the business clock, read once here.
    const businessYear = Number(app.clock.today().slice(0, 4));
    const values = buildNewClient(request.body, businessYear);
    return withTransaction(app.db, async (tx) => {
      const row = await clientsWriteRepo.insert(tx, auth.practiceId, auth.personId, values);
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "create",
          entityType: "client",
          entityId: row.id,
          clientId: row.id,
          meta: { fields: filledFields(values) },
        }),
      );
      return toClient(row);
    });
  });

  defineRoute(app, routes.clientUpdate, async (request) => {
    const auth = requireAuth(request);
    const { clientId } = request.params;
    return withTransaction(app.db, async (tx) => {
      const current = await clientsWriteRepo.lockById(tx, auth.practiceId, clientId);
      if (!current) throw problem(404, PROBLEM_CODES.notFound);
      const { set, fields } = buildPatch(current, request.body);
      if (fields.length === 0) return toClient(current);
      const row = await clientsWriteRepo.update(tx, auth.practiceId, clientId, set);
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "update",
          entityType: "client",
          entityId: clientId,
          clientId,
          meta: { fields },
        }),
      );
      return toClient(row);
    });
  });

  defineRoute(app, routes.clientDuplicates, async (request) => {
    const auth = requireAuth(request);
    const text = request.query.name;
    const query = searchQuery(text);
    const answer =
      query.length < DUPLICATE_MIN_CHARS
        ? { clients: [] }
        : buildDuplicates(
            query,
            await clientsWriteRepo.duplicateCandidates(app.db, auth.practiceId, query, duplicateWords(query)),
          );
    await app.audit.record(
      app.db,
      auditEntryFor(request, {
        action: "view",
        entityType: "client_duplicates",
        meta: { length: text.length, count: answer.clients.length },
      }),
    );
    return answer;
  });
}
