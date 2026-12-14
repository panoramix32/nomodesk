// Attachments (SPEC §8). Upload is multipart (field `file`); download is streamed bytes.
import { z } from "zod";
import { Id, Instant } from "./common.js";

export const ATTACHMENT_LIMITS = {
  /** Default per-file limit (`UPLOAD_MAX_BYTES`). */
  maxBytes: 20 * 1024 * 1024,
  perEvent: 10,
  /** Default per-practice quota (`STORAGE_QUOTA_BYTES`). */
  quotaBytes: 5 * 1024 * 1024 * 1024,
  fileNameMax: 255,
} as const;

/** Name of the multipart field that carries the file. */
export const ATTACHMENT_FIELD = "file";

export const AttachmentSchema = z.object({
  id: Id,
  eventId: Id,
  matterId: Id,
  clientId: Id,
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().min(0),
  sha256: z.string(),
  uploadedBy: Id,
  createdAt: Instant,
});
export type Attachment = z.infer<typeof AttachmentSchema>;
