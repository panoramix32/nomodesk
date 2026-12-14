// The actions module (SPEC §4.1, §4.2, §5, §7): complete and reopen a step, and one-click time (+15′ / +30′).
// Every write runs in one transaction with its audit row (a failing audit insert rolls the write back and answers 500)
// and is refused with 404 for a step outside the practice and 409 `matter.archived` on an archived matter
// (`mattersRepo.assertActive`). Create, edit, delete and chain replacement arrive with T-18 in this module.
//
// Double submit: completing a done step or reopening an open one is not an error. The step is returned as it is, the
// first completion keeps its time and author, and no second audit row is written (nothing changed). The two
// conditional UPDATEs make this safe when the two requests race.
//
// One-click time: one quick event per step, author and business day (the Europe/Athens date of the clock). The first
// click inserts it, later clicks add their minutes in the same SQL statement (`eventsRepo.addQuickMinutes`), so two
// clicks sent at once both count. Every click is a new click: there is no idempotency key in the contract.
import { PROBLEM_CODES, routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { withTransaction, type Tx } from "../../db/client.js";
import { auditEntryFor } from "../../lib/audit.js";
import { problem } from "../../lib/problem.js";
import { defineRoute } from "../../lib/route.js";
import { eventsRepo, resolveRateCents } from "../events/repo.js";
import { mattersRepo } from "../matters/repo.js";
import { peopleRepo } from "../people/repo.js";
import { requireAuth } from "../practice/auth.js";
import { actionsRepo } from "./repo.js";
import { assertOpenForTime, mapQuickTimeError } from "./service.js";

export default async function actionsRoutes(app: FastifyInstance): Promise<void> {
  /** The step and its (active) matter, inside `tx`: 404 when either is not in the practice, 409 when archived. */
  async function loadForWrite(tx: Tx, practiceId: string, actionId: string, options: { lock?: "share" } = {}) {
    const action = await actionsRepo.getById(tx, practiceId, actionId, options);
    if (!action) throw problem(404, PROBLEM_CODES.notFound);
    const matter = await mattersRepo.assertActive(tx, practiceId, action.matterId);
    return { action, matter };
  }

  defineRoute(app, routes.actionComplete, async (request) => {
    const auth = requireAuth(request);
    const { actionId } = request.params;
    return withTransaction(app.db, async (tx) => {
      const { matter } = await loadForWrite(tx, auth.practiceId, actionId);
      const result = await actionsRepo.completeStep(tx, auth.practiceId, actionId, auth.personId);
      if (!result) throw problem(404, PROBLEM_CODES.notFound);
      if (result.changed) {
        await app.audit.record(
          tx,
          auditEntryFor(request, {
            action: "complete",
            entityType: "action",
            entityId: actionId,
            clientId: matter.clientId,
            matterId: matter.id,
            meta: { fields: ["status", "doneAt", "doneBy"] },
          }),
        );
      }
      return result.step;
    });
  });

  defineRoute(app, routes.actionReopen, async (request) => {
    const auth = requireAuth(request);
    const { actionId } = request.params;
    return withTransaction(app.db, async (tx) => {
      const { matter } = await loadForWrite(tx, auth.practiceId, actionId);
      const result = await actionsRepo.reopenStep(tx, auth.practiceId, actionId);
      if (!result) throw problem(404, PROBLEM_CODES.notFound);
      if (result.changed) {
        await app.audit.record(
          tx,
          auditEntryFor(request, {
            action: "reopen",
            entityType: "action",
            entityId: actionId,
            clientId: matter.clientId,
            matterId: matter.id,
            meta: { fields: ["status", "doneAt", "doneBy"] },
          }),
        );
      }
      return result.step;
    });
  });

  defineRoute(app, routes.actionQuickTime, async (request) => {
    const auth = requireAuth(request);
    const { actionId } = request.params;
    const { minutes } = request.body;
    const today = app.clock.today();
    try {
      return await withTransaction(app.db, async (tx) => {
        // Share lock: a concurrent completion of this step waits for this transaction (or this one for it).
        const { action, matter } = await loadForWrite(tx, auth.practiceId, actionId, { lock: "share" });
        assertOpenForTime(action);
        const author = await peopleRepo.getById(tx, auth.practiceId, auth.personId);
        if (!author) throw problem(404, PROBLEM_CODES.notFound);
        const rateCents = await resolveRateCents(tx, matter.id, auth.personId);
        const event = await eventsRepo.addQuickMinutes(tx, {
          practiceId: auth.practiceId,
          matterId: matter.id,
          actionId,
          authorPersonId: auth.personId,
          occurredOn: today,
          minutes,
          note: action.title,
          rateCents,
          // Entries of an external associate are never billable (SPEC §4.3).
          billable: author.kind === "user",
        });
        const totals = await eventsRepo.minutesOn(tx, auth.practiceId, today, auth.personId);
        await app.audit.record(
          tx,
          auditEntryFor(request, {
            action: "quick_time",
            entityType: "action",
            entityId: actionId,
            clientId: matter.clientId,
            matterId: matter.id,
            meta: { fields: ["minutes"] },
          }),
        );
        return {
          eventId: event.id,
          actionId,
          matterId: matter.id,
          matterCode: matter.code,
          occurredOn: today,
          minutes: event.minutes,
          myMinutesToday: totals.mine,
          officeMinutesToday: totals.office,
        };
      });
    } catch (error) {
      throw mapQuickTimeError(error);
    }
  });
}
