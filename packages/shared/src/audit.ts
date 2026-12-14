// Access log (SPEC §7). Rows carry ids, field names and counts only: no names, titles, notes or search terms.
import { z } from "zod";
import { Id, Instant, IsoDate } from "./common.js";

/** Action names written by the recorder. The response keeps `action` an open string. */
export const AUDIT_ACTIONS = [
  "read",
  "view",
  "create",
  "update",
  "delete",
  "complete",
  "reopen",
  "archive",
  "quick_time",
  "upload",
  "download",
  "export",
  "replace_steps",
  "review",
  "invite",
  "resend_invite",
  "deactivate",
  "remove",
  "rate_change",
  "login",
  "login_failed",
  "logout",
  "password_change",
  "password_reset",
  "feed_create",
  "feed_read",
  "feed_revoke",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AuditQuery = z.strictObject({
  clientId: Id.optional(),
  actorId: Id.optional(),
  from: IsoDate.optional(),
  to: IsoDate.optional(),
  cursor: z.string().min(1).max(200).optional(),
});
export type AuditQuery = z.infer<typeof AuditQuery>;

export const AuditEntrySchema = z.object({
  id: Id,
  at: Instant,
  /** Null = the system. */
  actorPersonId: Id.nullable(),
  actorName: z.string().nullable(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string().nullable(),
  clientId: Id.nullable(),
  matterId: Id.nullable(),
  ip: z.string().nullable(),
  requestId: z.string().nullable(),
  /** Changed field names and counts only. */
  meta: z.record(z.string(), z.unknown()),
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;

/** Newest first, 100 rows per page; `nextCursor` null on the last page. */
export const AuditListResponse = z.object({
  entries: z.array(AuditEntrySchema),
  nextCursor: z.string().nullable(),
});
export type AuditListResponse = z.infer<typeof AuditListResponse>;
