// Data access of attachments (SPEC §3, §8). Every query is scoped by practice_id, and every join repeats it.
import { and, asc, count, eq, sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { attachments, events, matters } from "../../db/schema/index.js";

/** An attachment row with its object key (the key never leaves the API). */
export interface AttachmentRow {
  id: string;
  eventId: string;
  matterId: string;
  clientId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  storageKey: string;
  uploadedBy: string;
  createdAt: Date;
}

export interface NewAttachment {
  id: string;
  practiceId: string;
  eventId: string;
  matterId: string;
  clientId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  storageKey: string;
  uploadedBy: string;
}

/** An attachment with the creator of its event, for the delete rule. */
export interface AttachmentForWrite extends AttachmentRow {
  eventCreatedBy: string;
}

const columns = {
  id: attachments.id,
  eventId: attachments.eventId,
  matterId: attachments.matterId,
  clientId: attachments.clientId,
  fileName: attachments.fileName,
  mimeType: attachments.mimeType,
  sizeBytes: attachments.sizeBytes,
  sha256: attachments.sha256,
  storageKey: attachments.storageKey,
  uploadedBy: attachments.uploadedBy,
  createdAt: attachments.createdAt,
};

/** The two ints of the practice's upload lock (pg_advisory_xact_lock(int, int)); a collision only serialises more. */
const UPLOAD_LOCK_CLASS = 0x4e4d4446; // "NMDF"

export const attachmentsRepo = {
  /**
   * One attachment of the practice whose event and matter are in the same practice, or null. Used by every download
   * and delete: an id of another practice, or a row whose parents do not match, is "not found".
   */
  async getForPractice(db: Db | Tx, practiceId: string, attachmentId: string): Promise<AttachmentForWrite | null> {
    const rows = await (db as Db)
      .select({ ...columns, eventCreatedBy: events.createdBy })
      .from(attachments)
      .innerJoin(
        events,
        and(eq(events.id, attachments.eventId), eq(events.practiceId, attachments.practiceId), eq(events.matterId, attachments.matterId)),
      )
      .innerJoin(matters, and(eq(matters.id, attachments.matterId), eq(matters.practiceId, attachments.practiceId)))
      .where(and(eq(attachments.practiceId, practiceId), eq(attachments.id, attachmentId)))
      .limit(1);
    return rows[0] ?? null;
  },

  /** The matter of an event of the practice and whether it is active, without a lock (the early refusals of an upload). */
  async eventContext(
    db: Db | Tx,
    practiceId: string,
    eventId: string,
  ): Promise<{ matterId: string; clientId: string; active: boolean } | null> {
    const rows = await (db as Db)
      .select({ matterId: matters.id, clientId: matters.clientId, status: matters.status })
      .from(events)
      .innerJoin(matters, and(eq(matters.id, events.matterId), eq(matters.practiceId, events.practiceId)))
      .where(and(eq(events.practiceId, practiceId), eq(events.id, eventId)))
      .limit(1);
    const row = rows[0];
    return row ? { matterId: row.matterId, clientId: row.clientId, active: row.status === "active" } : null;
  },

  /** Every attachment of a client (export, deletion), oldest first. */
  async listForClient(db: Db | Tx, practiceId: string, clientId: string): Promise<AttachmentRow[]> {
    return (db as Db)
      .select(columns)
      .from(attachments)
      .where(and(eq(attachments.practiceId, practiceId), eq(attachments.clientId, clientId)))
      .orderBy(asc(attachments.createdAt), asc(attachments.id));
  },

  /** The ids and keys of an event's attachments; the event's practice scopes the rows. */
  async keysForEvent(db: Db | Tx, eventId: string): Promise<{ id: string; storageKey: string }[]> {
    return (db as Db)
      .select({ id: attachments.id, storageKey: attachments.storageKey })
      .from(attachments)
      .innerJoin(events, and(eq(events.id, attachments.eventId), eq(events.practiceId, attachments.practiceId)))
      .where(eq(attachments.eventId, eventId))
      .orderBy(asc(attachments.id));
  },

  /**
   * Serialises the uploads of one practice until the transaction ends, so the quota and the per-event count are read
   * and the row inserted without another upload in between.
   */
  async lockPracticeUploads(tx: Tx, practiceId: string): Promise<void> {
    await tx.execute(sql`select pg_advisory_xact_lock(${UPLOAD_LOCK_CLASS}::int, hashtext(${practiceId}))`);
  },

  async countForEvent(db: Db | Tx, practiceId: string, eventId: string): Promise<number> {
    const rows = await (db as Db)
      .select({ n: count() })
      .from(attachments)
      .where(and(eq(attachments.practiceId, practiceId), eq(attachments.eventId, eventId)));
    return rows[0]?.n ?? 0;
  },

  /** Bytes stored for the practice. */
  async usedBytes(db: Db | Tx, practiceId: string): Promise<number> {
    const rows = await (db as Db)
      .select({ total: sql<string>`coalesce(sum(${attachments.sizeBytes}), 0)::text` })
      .from(attachments)
      .where(eq(attachments.practiceId, practiceId));
    return Number(rows[0]?.total ?? 0);
  },

  async insert(tx: Db | Tx, row: NewAttachment): Promise<AttachmentRow> {
    const inserted = await (tx as Db).insert(attachments).values(row).returning(columns);
    const created = inserted[0];
    if (!created) throw new Error("attachment insert returned no row");
    return created;
  },

  /** Deletes one attachment row of the practice; returns its key, or null when it was already gone. */
  async deleteById(tx: Db | Tx, practiceId: string, attachmentId: string): Promise<{ storageKey: string } | null> {
    const rows = await (tx as Db)
      .delete(attachments)
      .where(and(eq(attachments.practiceId, practiceId), eq(attachments.id, attachmentId)))
      .returning({ storageKey: attachments.storageKey });
    return rows[0] ?? null;
  },

  /** Deletes every attachment row of a client; returns their ids and keys. */
  async deleteForClient(tx: Db | Tx, practiceId: string, clientId: string): Promise<{ id: string; storageKey: string }[]> {
    return (tx as Db)
      .delete(attachments)
      .where(and(eq(attachments.practiceId, practiceId), eq(attachments.clientId, clientId)))
      .returning({ id: attachments.id, storageKey: attachments.storageKey });
  },

  /** True when the row exists (checked after a failed commit, before an object is removed). */
  async exists(db: Db | Tx, practiceId: string, attachmentId: string): Promise<boolean> {
    const rows = await (db as Db)
      .select({ id: attachments.id })
      .from(attachments)
      .where(and(eq(attachments.practiceId, practiceId), eq(attachments.id, attachmentId)))
      .limit(1);
    return rows.length > 0;
  },
};
