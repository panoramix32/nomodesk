// The matters-write module (SPEC §4.4 to §4.6, §5, §7, ADR-23): next code, open, edit, archive, reopen and named dates.
// The read side (register, matter page) is modules/matters; this sibling module registers its own routes and imports
// the read model, never edits it. Every write runs in one transaction with exactly one audit row (a failing audit
// insert rolls back the write, the counter included, and answers 500). Audit rows carry ids and field names only.
// The business date (opening date, closing date, code year) comes from the business clock (SPEC §2.5).
import { routes } from "@nomodesk/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { withTransaction, type Tx } from "../../db/client.js";
import { auditEntryFor, type AuditEntry } from "../../lib/audit.js";
import { defineRoute } from "../../lib/route.js";
import { requireAuth } from "../practice/auth.js";
import {
  archiveMatter,
  nextCode,
  openMatter,
  reopenMatter,
  setAnchorDates,
  updateMatter,
  type MatterChange,
} from "./writes.js";

export default async function mattersWriteRoutes(app: FastifyInstance): Promise<void> {
  /** The audit row of a change to an existing matter, written in `tx`. */
  async function auditMatter(
    tx: Tx,
    request: FastifyRequest,
    action: AuditEntry["action"],
    change: MatterChange,
    meta: AuditEntry["meta"],
  ): Promise<void> {
    await app.audit.record(
      tx,
      auditEntryFor(request, {
        action,
        entityType: "matter",
        entityId: change.matter.id,
        clientId: change.matter.clientId,
        matterId: change.matter.id,
        ...(meta ? { meta } : {}),
      }),
    );
  }

  defineRoute(app, routes.matterNextCode, async (request) => {
    const auth = requireAuth(request);
    return withTransaction(app.db, (tx) => nextCode(tx, auth.practiceId, app.clock.today()));
  });

  defineRoute(app, routes.matterOpen, async (request) => {
    const auth = requireAuth(request);
    const today = app.clock.today();
    return withTransaction(app.db, async (tx) => {
      const opened = await openMatter(tx, auth, request.body, today);
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "create",
          entityType: "matter",
          entityId: opened.matter.id,
          clientId: opened.matter.clientId,
          matterId: opened.matter.id,
          meta: { stepCount: opened.chain?.steps.length ?? 0 },
        }),
      );
      return opened;
    });
  });

  defineRoute(app, routes.matterUpdate, async (request) => {
    const auth = requireAuth(request);
    return withTransaction(app.db, async (tx) => {
      const change = await updateMatter(tx, auth, request.params.matterId, request.body);
      if (change.fields.length > 0) await auditMatter(tx, request, "update", change, { fields: change.fields });
      return change.page;
    });
  });

  defineRoute(app, routes.matterArchive, async (request) => {
    const auth = requireAuth(request);
    const today = app.clock.today();
    return withTransaction(app.db, async (tx) => {
      const change = await archiveMatter(tx, auth, request.params.matterId, today);
      await auditMatter(tx, request, "archive", change, { fields: change.fields });
      return change.page;
    });
  });

  defineRoute(app, routes.matterReopen, async (request) => {
    const auth = requireAuth(request);
    return withTransaction(app.db, async (tx) => {
      const change = await reopenMatter(tx, auth, request.params.matterId);
      if (change.fields.length > 0) await auditMatter(tx, request, "reopen", change, { fields: change.fields });
      return change.page;
    });
  });

  defineRoute(app, routes.matterAnchorDates, async (request) => {
    const auth = requireAuth(request);
    return withTransaction(app.db, async (tx) => {
      const change = await setAnchorDates(tx, auth, request.params.matterId, request.body);
      if (change.fields.length > 0) {
        await auditMatter(tx, request, "update", change, { fields: change.fields, count: change.dates, stepCount: change.steps });
      }
      return change.page;
    });
  });
}
