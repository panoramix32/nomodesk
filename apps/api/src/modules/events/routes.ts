// The events module (SPEC §4.3, §4.6, §5, §6.1, §7). Read: `GET /matters/:matterId/events`, the matter timeline newest first
// with cursor paging (default 50, at most 100); a detail read, so one `read` audit row (entity `timeline`) is written
// after the query and before the answer. Write: `POST /matters/:matterId/events` (the composer), `PATCH` and
// `DELETE /events/:eventId`. Every write runs in one transaction with its audit rows (a failing audit insert rolls the
// write back and answers 500). The rules live in writes.ts and rules.ts. `POST /matters/:matterId/events` honours the
// Idempotency-Key header (wave 4, SPEC §4.2, modules/idempotency): a repeat under the same key gets the stored answer. The module is wrapped with fastify-plugin so
// that `app.eventDeleteHooks` is visible to the modules registered before it (attachments).
import { PROBLEM_CODES, routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { withTransaction, type Tx } from "../../db/client.js";
import { auditEntryFor } from "../../lib/audit.js";
import { problem } from "../../lib/problem.js";
import { defineRoute } from "../../lib/route.js";
import { idempotencyClaimOf, sendOutcome } from "../idempotency/http.js";
import { answerOf, withIdempotency } from "../idempotency/service.js";
import { mattersRepo } from "../matters/repo.js";
import { requireAuth } from "../practice/auth.js";
import { decodeTimelineCursor } from "./cursor.js";
import { ensureEventDeleteHooks, runAfterCommit, type AfterCommit } from "./hooks.js";
import { eventsRepo } from "./repo.js";
import { buildTimelinePage } from "./service.js";
import { eventsService } from "./writes.js";

async function eventsRoutes(app: FastifyInstance): Promise<void> {
  ensureEventDeleteHooks(app);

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

  defineRoute(app, routes.eventCreate, async (request, reply) => {
    const auth = requireAuth(request);
    const { matterId } = request.params;
    const body = request.body;
    // Read and checked before the transaction opens: a malformed key answers 400 and touches nothing.
    const claim = idempotencyClaimOf(request, "eventCreate", auth);

    /** The entry with its links, the optional completed and next step, and their audit rows, inside `tx`. */
    const create = async (tx: Tx) => {
      const created = await eventsService.createEvent(tx, auth, matterId, body);
      const { event, matter, nextStep, completedStep } = created;
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "create",
          entityType: "event",
          entityId: event.id,
          clientId: matter.clientId,
          matterId: matter.id,
          meta: { linkCount: event.links.length },
        }),
      );
      if (completedStep) {
        await app.audit.record(
          tx,
          auditEntryFor(request, {
            action: "complete",
            entityType: "action",
            entityId: completedStep.id,
            clientId: matter.clientId,
            matterId: matter.id,
            meta: { fields: ["status", "doneAt", "doneBy"] },
          }),
        );
      }
      if (nextStep) {
        await app.audit.record(
          tx,
          auditEntryFor(request, {
            action: "create",
            entityType: "action",
            entityId: nextStep.id,
            clientId: matter.clientId,
            matterId: matter.id,
            meta: { fields: ["title", "ownerPersonId", "dueOn", "isDeadline"] },
          }),
        );
      }
      return { event, nextStep, completedStep };
    };

    if (claim === null) return withTransaction(app.db, create);
    // With a key: the claim first (the first lock of the transaction), then the entry and its audit rows, then the
    // stored answer, in one COMMIT; a repeat is answered from the stored row and writes nothing (SPEC §4.2). The
    // stored body holds the note: it is never logged and goes with the entry (event_id cascades).
    const outcome = await withTransaction(app.db, (tx) =>
      withIdempotency(tx, claim, async () => {
        const result = await create(tx);
        return answerOf("eventCreate", result, result.event.id);
      }),
    );
    return sendOutcome(reply, outcome);
  });

  defineRoute(app, routes.eventUpdate, async (request) => {
    const auth = requireAuth(request);
    const { eventId } = request.params;
    const body = request.body;
    return withTransaction(app.db, async (tx) => {
      const { event, matter, fields } = await eventsService.updateEvent(tx, auth, eventId, body);
      if (fields.length > 0) {
        await app.audit.record(
          tx,
          auditEntryFor(request, {
            action: "update",
            entityType: "event",
            entityId: eventId,
            clientId: matter.clientId,
            matterId: matter.id,
            meta: { fields },
          }),
        );
      }
      return event;
    });
  });

  defineRoute(app, routes.eventDelete, async (request) => {
    const auth = requireAuth(request);
    const { eventId } = request.params;
    const afterCommit: AfterCommit[] = [];
    await withTransaction(app.db, (tx) =>
      eventsService.deleteEvent(tx, auth, eventId, {
        // The audit row first, then the hooks (objects of the attachments): a failing audit leaves no object removed.
        beforeDelete: async (hookTx, id, context) => {
          await app.audit.record(
            hookTx,
            auditEntryFor(request, {
              action: "delete",
              entityType: "event",
              entityId: id,
              clientId: context.clientId,
              matterId: context.matterId,
            }),
          );
          afterCommit.push(...(await app.eventDeleteHooks.run(hookTx, id)));
        },
      }),
    );
    // Committed: now the steps outside the database. A failure is logged by event id, hook index and error name only
    // (an error message can carry a path or a file name); it never changes the 204 already decided.
    await runAfterCommit(afterCommit, (hook, error) => {
      const e = error as { name?: unknown; code?: unknown } | null;
      request.log.error(
        {
          eventId,
          hook,
          errorName: typeof e?.name === "string" ? e.name : "unknown",
          errorCode: typeof e?.code === "string" ? e.code : null,
        },
        "event delete: an after-commit step failed",
      );
    });
  });
}

export default fp(eventsRoutes, { name: "nomodesk-events", fastify: "5.x" });
