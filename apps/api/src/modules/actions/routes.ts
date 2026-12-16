// The actions module (SPEC §4.1, §4.2, §4.4, §4.11, §5): complete and reopen a step, one-click time (+15′ / +30′),
// standalone steps (create, edit, delete) and the replacement of a chain's open steps. Every write runs in one
// transaction with its audit row (a failing audit insert rolls the write back and answers 500), is refused with 404
// for a step, chain or matter outside the practice and with 409 `matter.archived` on an archived matter.
//
// Locks: every write here share-locks the matter row first (`eventsRepo.lockMatterShared`), then the chain row, then
// the step rows (writes.ts). Archiving, reopening, editing a matter and setting its named dates lock the matter row
// `for update` (matters-write), so a step cannot be completed, added or edited on a matter while it is being archived.
//
// Double submit: completing a done step or reopening an open one is not an error. The step is returned as it is, the
// first completion keeps its time and author, and no second audit row is written (nothing changed). The two
// conditional UPDATEs make this safe when the two requests race.
//
// One-click time: one quick event per step, author and business day (the Europe/Athens date of the clock). The first
// click inserts it, later clicks add their minutes in the same SQL statement (`eventsRepo.addQuickMinutes`), so two
// clicks sent at once both count. A click without the Idempotency-Key header is a new click every time; with it, the
// key is claimed first (before the matter, chain and step locks) and a repeat gets the stored answer (wave 4, SPEC
// §4.2, modules/idempotency).
import { PROBLEM_CODES, routes, type QuickTimeResponse } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { withTransaction, type Tx } from "../../db/client.js";
import { auditEntryFor } from "../../lib/audit.js";
import { problem } from "../../lib/problem.js";
import { defineRoute } from "../../lib/route.js";
import { eventsRepo, resolveRateCents } from "../events/repo.js";
import { idempotencyClaimOf, sendOutcome } from "../idempotency/http.js";
import { answerOf, withIdempotency } from "../idempotency/service.js";
import { peopleRepo } from "../people/repo.js";
import { requireAuth } from "../practice/auth.js";
import { actionsRepo } from "./repo.js";
import { assertOpenForTime, mapQuickTimeError } from "./service.js";
import { activeMatterShared, createStep, deleteStep, replaceChainSteps, updateStep } from "./writes.js";

export default async function actionsRoutes(app: FastifyInstance): Promise<void> {
  /**
   * The step and its (active) matter, inside `tx`: 404 when either is not in the practice, 409 when archived. The
   * matter row is share-locked before the step is touched (lock order of writes.ts). `lock: "share"` re-reads the step
   * with a share lock, so a concurrent completion waits for this transaction (or this one for it).
   */
  async function loadForWrite(tx: Tx, practiceId: string, actionId: string, options: { lock?: "share" } = {}) {
    const found = await actionsRepo.getById(tx, practiceId, actionId);
    if (!found) throw problem(404, PROBLEM_CODES.notFound);
    const matter = await activeMatterShared(tx, practiceId, found.matterId);
    const action = options.lock ? await actionsRepo.getById(tx, practiceId, actionId, options) : found;
    if (!action) throw problem(404, PROBLEM_CODES.notFound);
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

  defineRoute(app, routes.actionQuickTime, async (request, reply) => {
    const auth = requireAuth(request);
    const { actionId } = request.params;
    const { minutes } = request.body;
    // Read and checked before the transaction opens: a malformed key answers 400 and touches nothing.
    const claim = idempotencyClaimOf(request, "actionQuickTime", auth);
    const today = app.clock.today();

    /** The click itself, inside `tx`: step and matter locks, the one quick entry, the audit row (as in wave 1). */
    const addMinutes = async (tx: Tx): Promise<QuickTimeResponse> => {
      const { action, matter } = await loadForWrite(tx, auth.practiceId, actionId, { lock: "share" });
      assertOpenForTime(action);
      const author = await peopleRepo.getById(tx, auth.practiceId, auth.personId);
      if (!author) throw problem(404, PROBLEM_CODES.notFound);
      const rateCents = await resolveRateCents(tx, matter.id, auth.personId, auth.practiceId);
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
    };

    try {
      if (claim === null) return await withTransaction(app.db, addMinutes);
      // With a key: the claim is the first statement (and lock) of the transaction, then the click, then the stored
      // answer, all in one COMMIT; a repeat is answered from the stored row and writes nothing (SPEC §4.2).
      const outcome = await withTransaction(app.db, (tx) =>
        withIdempotency(tx, claim, async () => {
          const body = await addMinutes(tx);
          return answerOf("actionQuickTime", body, body.eventId);
        }),
      );
      return sendOutcome(reply, outcome);
    } catch (error) {
      throw mapQuickTimeError(error);
    }
  });

  defineRoute(app, routes.actionCreate, async (request) => {
    const auth = requireAuth(request);
    return withTransaction(app.db, async (tx) => {
      const { step, matter } = await createStep(tx, auth, request.params.matterId, request.body);
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "create",
          entityType: "action",
          entityId: step.id,
          clientId: matter.clientId,
          matterId: matter.id,
        }),
      );
      return step;
    });
  });

  defineRoute(app, routes.actionUpdate, async (request) => {
    const auth = requireAuth(request);
    const { actionId } = request.params;
    return withTransaction(app.db, async (tx) => {
      const { step, matter, fields } = await updateStep(tx, auth, actionId, request.body);
      if (fields.length > 0) {
        await app.audit.record(
          tx,
          auditEntryFor(request, {
            action: "update",
            entityType: "action",
            entityId: actionId,
            clientId: matter.clientId,
            matterId: matter.id,
            meta: { fields },
          }),
        );
      }
      return step;
    });
  });

  defineRoute(app, routes.actionDelete, async (request) => {
    const auth = requireAuth(request);
    const { actionId } = request.params;
    await withTransaction(app.db, async (tx) => {
      const { matter } = await deleteStep(tx, auth, actionId);
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "delete",
          entityType: "action",
          entityId: actionId,
          clientId: matter.clientId,
          matterId: matter.id,
        }),
      );
    });
  });

  defineRoute(app, routes.chainReplaceSteps, async (request) => {
    const auth = requireAuth(request);
    const { matterId, chainId } = request.params;
    return withTransaction(app.db, async (tx) => {
      const result = await replaceChainSteps(tx, auth, matterId, chainId, request.body);
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "replace_steps",
          entityType: "chain",
          entityId: result.chain.id,
          clientId: result.matter.clientId,
          matterId: result.matter.id,
          meta: { count: request.body.steps.length, addedCount: result.added, removedCount: result.removed },
        }),
      );
      return result.chain;
    });
  });
}
