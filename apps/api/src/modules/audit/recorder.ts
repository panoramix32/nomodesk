// The Postgres audit recorder (SPEC §7), installed by the audit module with `app.setAuditRecorder`. It only INSERTs:
// the migration's triggers reject every UPDATE and any DELETE younger than 24 months. A write is audited in the
// caller's transaction (pass the `tx`); a read with `app.db` before the response is sent.
//
// Fail closed: an entry that cannot be written (an invalid id, a database error) throws a 500
// `audit.unavailable` carrying the original error as its `cause`, so the request fails and a write rolls back. Nothing
// is swallowed. Row content is limited to ids, the action, the entity type, IP, request id and an allow-listed `meta`
// (field names, counts, lengths); see meta.ts.
import { isIP } from "node:net";
import { AUDIT_ACTIONS } from "@nomodesk/shared";
import type { Db, Tx } from "../../db/client.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import { problem, type AppError } from "../../lib/problem.js";
import { sanitizeAuditMeta } from "./meta.js";
import { auditRepo, type NewAuditRow } from "./repo.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A table or view name: `client`, `matter`, `today`, `calendar_feed`. */
const ENTITY_TYPE = /^[a-z][a-z0-9_]{0,39}$/;
/** Fastify request ids are UUIDs; anything else that is not a short token is not stored. */
const REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const ACTIONS: ReadonlySet<string> = new Set(AUDIT_ACTIONS);

/** Where dropped meta keys are reported (pino's logger fits). */
export interface AuditRecorderLog {
  warn(obj: object, msg: string): void;
}

/** An entry that cannot be stored as given; the message names the member, never its value. */
export class AuditEntryError extends Error {
  constructor(member: string) {
    super(`audit entry rejected: ${member} is invalid`);
    this.name = "AuditEntryError";
  }
}

function requiredUuid(value: string | null | undefined, member: string): string {
  if (typeof value !== "string" || !UUID.test(value)) throw new AuditEntryError(member);
  return value;
}

function optionalUuid(value: string | null | undefined, member: string): string | null {
  if (value === undefined || value === null) return null;
  return requiredUuid(value, member);
}

/** The row an entry becomes, plus the meta keys that were dropped. Throws AuditEntryError on a malformed entry. */
export function toAuditRow(entry: AuditEntry): { row: NewAuditRow; droppedMeta: string[] } {
  if (!ACTIONS.has(entry.action)) throw new AuditEntryError("action");
  if (typeof entry.entityType !== "string" || !ENTITY_TYPE.test(entry.entityType)) {
    throw new AuditEntryError("entityType");
  }
  const { meta, dropped } = sanitizeAuditMeta(entry.meta);
  const ip = typeof entry.ip === "string" && isIP(entry.ip) !== 0 ? entry.ip : null;
  const requestId = typeof entry.requestId === "string" && REQUEST_ID.test(entry.requestId) ? entry.requestId : null;
  return {
    row: {
      practiceId: requiredUuid(entry.practiceId, "practiceId"),
      actorPersonId: optionalUuid(entry.actorPersonId, "actorPersonId"),
      action: entry.action,
      entityType: entry.entityType,
      entityId: optionalUuid(entry.entityId, "entityId"),
      clientId: optionalUuid(entry.clientId, "clientId"),
      matterId: optionalUuid(entry.matterId, "matterId"),
      ip,
      requestId,
      meta,
    },
    droppedMeta: dropped,
  };
}

/** The 500 a failed audit write turns into; the original error stays on `cause` for the error log. */
export function auditFailure(cause: unknown): AppError {
  const error = problem(500, "audit.unavailable");
  Object.defineProperty(error, "cause", { value: cause, enumerable: false, configurable: true, writable: true });
  return error;
}

export class PgAuditRecorder implements AuditRecorder {
  constructor(private readonly log?: AuditRecorderLog) {}

  async record(db: Db | Tx, entry: AuditEntry): Promise<void> {
    let prepared: ReturnType<typeof toAuditRow>;
    try {
      prepared = toAuditRow(entry);
    } catch (err) {
      throw auditFailure(err);
    }
    if (prepared.droppedMeta.length > 0) {
      this.log?.warn(
        { droppedMetaKeys: prepared.droppedMeta, action: entry.action, entityType: entry.entityType },
        "audit meta keys outside the allow-list were dropped",
      );
    }
    try {
      await auditRepo.insert(db, prepared.row);
    } catch (err) {
      throw auditFailure(err);
    }
  }
}
