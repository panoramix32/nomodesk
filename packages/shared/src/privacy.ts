// Data-subject rights (SPEC §11.2): own-data export, client export and deletion, user removal.
import { z } from "zod";
import { AuditEntrySchema } from "./audit.js";
import { FIELD_LIMITS, Instant } from "./common.js";
import { PersonSchema } from "./people.js";

/** `GET /me/export`: the caller's profile and the caller's own audit entries. */
export const MyDataExport = z.object({
  exportedAt: Instant,
  person: PersonSchema,
  auditEntries: z.array(AuditEntrySchema),
});
export type MyDataExport = z.infer<typeof MyDataExport>;

/** Deletion goes ahead only when `confirmName` equals the client's exact name (400 otherwise). */
export const DeleteClientRequest = z.strictObject({
  confirmName: z.string().min(1).max(FIELD_LIMITS.clientName),
});
export type DeleteClientRequest = z.infer<typeof DeleteClientRequest>;

export const CLIENT_EXPORT_CONTENT_TYPE = "application/zip";
