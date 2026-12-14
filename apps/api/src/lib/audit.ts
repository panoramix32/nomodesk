// The audit recorder contract (SPEC §7). A write is audited in the same transaction (pass the `tx`); a read is audited
// before the response is sent, and a failed insert fails the request with 500 (fail closed). Rows carry ids, field
// names and counts only: never names, titles, note text, search terms or attempted passwords. The Postgres recorder
// lives in modules/audit (T-7) and is installed with `app.setAuditRecorder`; until then the fail-closed default
// refuses to pretend that anything was recorded.
import type { AuditAction } from "@nomodesk/shared";
import type { FastifyRequest } from "fastify";
import type { Db, Tx } from "../db/client.js";
import { problem } from "./problem.js";

export type AuditMetaValue = string | number | boolean | null | string[];

export interface AuditEntry {
  practiceId: string;
  /** Null = the system (jobs) or an anonymous caller (failed sign-in). */
  actorPersonId: string | null;
  action: AuditAction;
  /** A table name (`client`, `matter`, …) or, for aggregate views, the view name (`today`, `register`, …). */
  entityType: string;
  entityId?: string | null;
  clientId?: string | null;
  matterId?: string | null;
  ip?: string | null;
  requestId?: string | null;
  /** Changed field names and counts only. */
  meta?: Record<string, AuditMetaValue>;
}

export interface AuditRecorder {
  record(db: Db | Tx, entry: AuditEntry): Promise<void>;
}

/** The default until a real recorder is installed: every call fails, so nothing is served unaudited. */
export const failClosedAuditRecorder: AuditRecorder = {
  async record() {
    throw problem(500, "audit.unavailable");
  },
};

/**
 * An entry pre-filled from the request: practice and actor from `request.auth`, the client IP (behind the trusted
 * proxy only) and the request id. Call sites add the action, entity and meta.
 */
export function auditEntryFor(
  request: FastifyRequest,
  entry: Omit<AuditEntry, "practiceId" | "actorPersonId" | "ip" | "requestId"> &
    Partial<Pick<AuditEntry, "practiceId" | "actorPersonId">>,
): AuditEntry {
  const practiceId = entry.practiceId ?? request.auth?.practiceId;
  if (!practiceId) throw new Error("auditEntryFor needs a practiceId when the request has no session");
  return {
    ...entry,
    practiceId,
    actorPersonId: entry.actorPersonId !== undefined ? entry.actorPersonId : (request.auth?.personId ?? null),
    ip: request.ip,
    requestId: request.id,
  };
}
