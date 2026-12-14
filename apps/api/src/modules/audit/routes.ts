// The audit module (SPEC §2.3, §7): installs the Postgres recorder behind `app.audit`, registers the daily
// `audit.retention` job and serves `GET /audit` to admins. Until this module loads, `app.audit` fails closed with
// 500 `audit.unavailable`; an `audit` override passed to buildApp (tests) keeps precedence over this recorder.
import { routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { auditEntryFor } from "../../lib/audit.js";
import { defineRoute } from "../../lib/route.js";
import { PgAuditRecorder } from "./recorder.js";
import { assertRetentionMonths, listAudit, purgeAuditLog } from "./service.js";

export const AUDIT_RETENTION_JOB = "audit.retention";
/** Daily at 03:10 Europe/Athens (the job registry evaluates crons in the business time zone). */
export const AUDIT_RETENTION_CRON = "10 3 * * *";

export default async function auditRoutes(app: FastifyInstance): Promise<void> {
  const months = app.config.AUDIT_RETENTION_MONTHS;
  // A retention the delete trigger would refuse is a configuration error: fail at boot, not every night.
  assertRetentionMonths(months);

  app.setAuditRecorder(new PgAuditRecorder(app.log));

  app.jobs.register(AUDIT_RETENTION_JOB, AUDIT_RETENTION_CRON, async () => {
    const deleted = await purgeAuditLog(app.db, months);
    app.log.info({ job: AUDIT_RETENTION_JOB, deleted }, "audit rows past retention deleted");
  });

  defineRoute(app, routes.auditList, async (request) => {
    const auth = request.auth;
    if (!auth) throw new Error("GET /audit reached its handler without a session");
    const page = await listAudit(app.db, auth.practiceId, request.query);
    // Looking at the access log is itself a read: recorded before the answer is sent; a failed insert fails the request.
    await app.audit.record(
      app.db,
      auditEntryFor(request, {
        action: "view",
        entityType: "audit",
        clientId: request.query.clientId ?? null,
        meta: { count: page.entries.length },
      }),
    );
    return page;
  });
}
