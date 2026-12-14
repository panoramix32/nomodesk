// Audit log services (SPEC §2.3, §7), framework-free: the viewer's page and the retention purge.
import type { AuditListResponse, AuditQuery } from "@nomodesk/shared";
import type { Db, Tx } from "../../db/client.js";
import { decodeAuditCursor, encodeAuditCursor } from "./cursor.js";
import { auditRepo, type AuditListRow } from "./repo.js";

/** Fixed page size of `GET /audit` (SPEC §5, §12.3). */
export const AUDIT_PAGE_SIZE = 100;

/**
 * The shortest retention the database allows: the DELETE trigger of the migration refuses rows younger than 24 months,
 * so a shorter setting could never be honoured and would only make the job fail.
 */
export const MIN_AUDIT_RETENTION_MONTHS = 24;

/** Refuses a retention the database trigger would reject (checked at boot and by every purge). */
export function assertRetentionMonths(months: number): void {
  if (!Number.isInteger(months) || months < MIN_AUDIT_RETENTION_MONTHS) {
    throw new RangeError(
      `AUDIT_RETENTION_MONTHS must be a whole number of at least ${MIN_AUDIT_RETENTION_MONTHS} (the audit_log delete trigger keeps 24 months)`,
    );
  }
}

/**
 * The `audit.retention` job: deletes the rows whose `at` is older than the database's now() minus `months` and returns
 * how many were deleted. It takes no clock: age is measured by the database, the same clock the delete trigger uses,
 * never FIXED_NOW or the application's time (SPEC §2.3, §2.5, ADR-15).
 */
export async function purgeAuditLog(db: Db | Tx, months: number): Promise<number> {
  assertRetentionMonths(months);
  return auditRepo.deleteOlderThanMonths(db, months);
}

export type AuditListEntry = AuditListResponse["entries"][number];

export function toAuditListEntry(row: AuditListRow): AuditListEntry {
  return {
    id: row.id,
    at: row.at.toISOString(),
    actorPersonId: row.actorPersonId,
    actorName: row.actorName,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    clientId: row.clientId,
    matterId: row.matterId,
    ip: row.ip,
    requestId: row.requestId,
    meta: row.meta,
  };
}

/** One page of the viewer: newest first, 100 rows, filtered by client, actor and civil date range, in one practice. */
export async function listAudit(db: Db | Tx, practiceId: string, query: AuditQuery): Promise<AuditListResponse> {
  const after = query.cursor !== undefined ? decodeAuditCursor(query.cursor) : undefined;
  const rows = await auditRepo.list(db, {
    practiceId,
    ...(query.clientId ? { clientId: query.clientId } : {}),
    ...(query.actorId ? { actorId: query.actorId } : {}),
    ...(query.from ? { from: query.from } : {}),
    ...(query.to ? { to: query.to } : {}),
    ...(after ? { after } : {}),
    limit: AUDIT_PAGE_SIZE + 1,
  });
  const page = rows.slice(0, AUDIT_PAGE_SIZE);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > AUDIT_PAGE_SIZE && last ? encodeAuditCursor({ at: last.atMicro, id: last.id }) : null;
  return { entries: page.map(toAuditListEntry), nextCursor };
}
