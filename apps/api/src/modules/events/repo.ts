// Data access of timeline entries (SPEC §3, §4.2, §4.3, §5). Every query is scoped by practice_id and every join
// repeats it. The timeline reads a page in three queries (entries, links, files) whatever the page holds.
import { randomBytes } from "node:crypto";
import { PROBLEM_CODES, type EventKind, type EventSource, type LinkKind, type TimelineEvent } from "@nomodesk/shared";
import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { attachments, eventLinks, events, matterPeople, matters, people } from "../../db/schema/index.js";
import { problem } from "../../lib/problem.js";
import type { TimelineCursor } from "./cursor.js";
import {
  hhmm,
  toTimelineEvent,
  type AttachmentRow,
  type EventLinkRow,
  type TimelineEventRow,
} from "./service.js";

/** What `eventsRepo.insert` stores. The rate is a snapshot supplied by the caller (`resolveRateCents`). */
export interface NewEvent {
  practiceId: string;
  matterId: string;
  occurredOn: string;
  /** `HH:mm`; both times or neither. */
  startTime?: string | null;
  endTime?: string | null;
  minutes: number;
  kind: EventKind;
  note: string | null;
  authorPersonId: string;
  billable: boolean;
  rateCents: number;
  source: EventSource;
  sourceActionId?: string | null;
  createdBy: string;
}

/** created_at in UTC with six fractional digits, the precision Postgres keeps (the cursor must not round it). */
const createdAtMicro = sql<string>`to_char(${events.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const eventColumns = {
  id: events.id,
  matterId: events.matterId,
  occurredOn: events.occurredOn,
  startTime: events.startTime,
  endTime: events.endTime,
  minutes: events.minutes,
  kind: events.kind,
  note: events.note,
  authorPersonId: events.authorPersonId,
  authorName: people.fullName,
  authorInitials: people.initials,
  authorKind: people.kind,
  billable: events.billable,
  rateCents: events.rateCents,
  source: events.source,
  sourceActionId: events.sourceActionId,
  createdBy: events.createdBy,
  createdAt: events.createdAt,
  createdAtMicro,
  updatedAt: events.updatedAt,
};

type SelectedEvent = Omit<TimelineEventRow, "startTime" | "endTime"> & {
  startTime: string | null;
  endTime: string | null;
};

const shape = (row: SelectedEvent): TimelineEventRow => ({
  ...row,
  startTime: hhmm(row.startTime),
  endTime: hhmm(row.endTime),
});

/**
 * The rows strictly after the cursor in timeline order: date desc, start time desc with untimed entries after the
 * timed ones of their day, creation desc, id desc.
 */
function after(cursor: TimelineCursor): SQL {
  const tiebreak = sql`(${events.createdAt} < ${cursor.at}::timestamptz or (${events.createdAt} = ${cursor.at}::timestamptz and ${events.id} < ${cursor.id}::uuid))`;
  const sameDay =
    cursor.time === null
      ? sql`(${events.startTime} is null and ${tiebreak})`
      : sql`(${events.startTime} < ${cursor.time}::time or ${events.startTime} is null or (${events.startTime} = ${cursor.time}::time and ${tiebreak}))`;
  return sql`(${events.occurredOn} < ${cursor.on}::date or (${events.occurredOn} = ${cursor.on}::date and ${sameDay}))`;
}

/**
 * Ids of the links of one entry whose own order is the order they were given: the first four bytes of each id are the
 * index and the rest is random (a valid version 4 uuid). The order lives in `event_links.position` since migration 0001
 * (ADR-26); the ids keep following it so that the code of wave 2, which lists links by id, still shows the same order
 * after a deploy rollback (images go back, the schema stays).
 */
export function orderedLinkIds(count: number): string[] {
  return Array.from({ length: count }, (_, index) => {
    const bytes = randomBytes(16);
    bytes.writeUInt32BE(index, 0);
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = bytes.toString("hex");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  });
}

/** The columns of an entry that a write rule reads. */
export interface EventWriteRow {
  id: string;
  matterId: string;
  occurredOn: string;
  startTime: string | null;
  endTime: string | null;
  minutes: number;
  authorPersonId: string;
  createdBy: string;
  source: EventSource;
}

/** The fields an edit may change; an absent key is left alone. */
export interface EventPatch {
  occurredOn?: string;
  startTime?: string | null;
  endTime?: string | null;
  minutes?: number;
  kind?: EventKind;
  note?: string;
  billable?: boolean;
  rateCents?: number;
}

export interface NewLink {
  url: string;
  label: string | null;
  kind: LinkKind;
}

/**
 * The rate snapshot of a new entry (SPEC §4.3): the matter's rate when set, else the author's default; 0 for an external.
 * Pass `practiceId` to scope the matter itself to the caller's practice (the author is always joined to the matter's
 * practice). A matter or an author that is not found (or an author of another practice than the matter) throws 404: a missing
 * source of the rate is never priced at 0.
 */
export async function resolveRateCents(
  tx: Db | Tx,
  matterId: string,
  authorPersonId: string,
  practiceId?: string,
): Promise<number> {
  const rows = await (tx as Db)
    .select({
      matterRate: matters.rateCents,
      defaultRate: people.defaultRateCents,
      kind: people.kind,
    })
    .from(matters)
    .innerJoin(people, and(eq(people.id, authorPersonId), eq(people.practiceId, matters.practiceId)))
    .where(practiceId === undefined ? eq(matters.id, matterId) : and(eq(matters.id, matterId), eq(matters.practiceId, practiceId)))
    .limit(1);
  const row = rows[0];
  if (!row) throw problem(404, PROBLEM_CODES.notFound);
  if (row.kind === "external") return 0;
  return row.matterRate ?? row.defaultRate;
}

export const eventsRepo = {
  /**
   * The entry for a write, its row locked until the transaction ends: concurrent edits, link replacements and deletes
   * of one entry run one after the other. Null when it is not in the practice.
   */
  async lockForWrite(tx: Db | Tx, practiceId: string, eventId: string): Promise<EventWriteRow | null> {
    const rows = await (tx as Db)
      .select({
        id: events.id,
        matterId: events.matterId,
        occurredOn: events.occurredOn,
        startTime: sql<string | null>`${events.startTime}::text`,
        endTime: sql<string | null>`${events.endTime}::text`,
        minutes: events.minutes,
        authorPersonId: events.authorPersonId,
        createdBy: events.createdBy,
        source: events.source,
      })
      .from(events)
      .where(and(eq(events.practiceId, practiceId), eq(events.id, eventId)))
      .limit(1)
      .for("update");
    const row = rows[0];
    if (!row) return null;
    return { ...row, startTime: hhmm(row.startTime), endTime: hhmm(row.endTime) };
  },

  /** Share-locks the matter row, so archiving it (an UPDATE of that row) waits for this transaction and vice versa. */
  async lockMatterShared(tx: Db | Tx, practiceId: string, matterId: string): Promise<void> {
    await (tx as Db)
      .select({ id: matters.id })
      .from(matters)
      .where(and(eq(matters.practiceId, practiceId), eq(matters.id, matterId)))
      .for("share");
  },

  /** True when the person is one of the matter's external associates (matter_people). */
  async isOnMatter(db: Db | Tx, practiceId: string, matterId: string, personId: string): Promise<boolean> {
    const rows = await (db as Db)
      .select({ personId: matterPeople.personId })
      .from(matterPeople)
      .where(
        and(
          eq(matterPeople.practiceId, practiceId),
          eq(matterPeople.matterId, matterId),
          eq(matterPeople.personId, personId),
        ),
      )
      .limit(1);
    return rows.length > 0;
  },

  /** Stores the links of an entry with the positions 0, 1, 2 … in the order given. */
  async insertLinks(tx: Db | Tx, practiceId: string, eventId: string, links: readonly NewLink[]): Promise<void> {
    if (links.length === 0) return;
    await (tx as Db)
      .insert(eventLinks)
      .values(
        orderedLinkIds(links.length).map((id, i) => ({
          id,
          practiceId,
          eventId,
          url: (links[i] as NewLink).url,
          label: (links[i] as NewLink).label,
          kind: (links[i] as NewLink).kind,
          position: i,
        })),
      );
  },

  /**
   * Replaces the list of links of an entry by `links`, in that order (call it with the entry row locked: two replacements
   * of one entry then run one after the other and the stored list is always one complete list).
   */
  async replaceLinks(tx: Db | Tx, practiceId: string, eventId: string, links: readonly NewLink[]): Promise<void> {
    await (tx as Db).delete(eventLinks).where(and(eq(eventLinks.practiceId, practiceId), eq(eventLinks.eventId, eventId)));
    await eventsRepo.insertLinks(tx, practiceId, eventId, links);
  },

  /** Changes the given fields of an entry (an absent key is left alone). */
  async update(tx: Db | Tx, practiceId: string, eventId: string, patch: EventPatch): Promise<boolean> {
    const rows = await (tx as Db)
      .update(events)
      .set({ ...patch, updatedAt: sql`now()` })
      .where(and(eq(events.practiceId, practiceId), eq(events.id, eventId)))
      .returning({ id: events.id });
    return rows.length > 0;
  },

  /** Deletes the entry; its links and attachment rows go with it (cascade). */
  async delete(tx: Db | Tx, practiceId: string, eventId: string): Promise<boolean> {
    const rows = await (tx as Db)
      .delete(events)
      .where(and(eq(events.practiceId, practiceId), eq(events.id, eventId)))
      .returning({ id: events.id });
    return rows.length > 0;
  },

  /** One entry of the practice with its author, links and files, or null. */
  async getById(db: Db | Tx, practiceId: string, eventId: string): Promise<TimelineEvent | null> {
    const rows = await (db as Db)
      .select(eventColumns)
      .from(events)
      .innerJoin(people, and(eq(people.id, events.authorPersonId), eq(people.practiceId, events.practiceId)))
      .where(and(eq(events.practiceId, practiceId), eq(events.id, eventId)))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const [links, files] = await Promise.all([
      eventsRepo.listLinks(db, practiceId, [eventId]),
      eventsRepo.listAttachments(db, practiceId, [eventId]),
    ]);
    return toTimelineEvent(shape(row), links, files);
  },

  /** Stores one entry and returns it as the timeline shows it (SPEC §4.3: the rate and the times are the caller's). */
  async insert(tx: Db | Tx, input: NewEvent): Promise<TimelineEvent> {
    const inserted = await (tx as Db)
      .insert(events)
      .values({
        practiceId: input.practiceId,
        matterId: input.matterId,
        occurredOn: input.occurredOn,
        startTime: input.startTime ?? null,
        endTime: input.endTime ?? null,
        minutes: input.minutes,
        kind: input.kind,
        note: input.note,
        authorPersonId: input.authorPersonId,
        billable: input.billable,
        rateCents: input.rateCents,
        source: input.source,
        sourceActionId: input.sourceActionId ?? null,
        createdBy: input.createdBy,
      })
      .returning({ id: events.id });
    const id = inserted[0]?.id;
    if (!id) throw new Error("event insert returned no row");
    const event = await eventsRepo.getById(tx, input.practiceId, id);
    if (!event) throw new Error("inserted event not readable");
    return event;
  },

  /**
   * One-click time (SPEC §4.2): adds `minutes` to the quick entry of this step, author and day, creating it on the
   * first click. A single `INSERT … ON CONFLICT DO UPDATE` on the partial unique index `events_quick_unique_idx`
   * (source_action_id, author_person_id, occurred_on) where source = 'quick': the database serialises concurrent
   * clicks on the index entry and the update adds to the committed value, so none is lost (no read-then-write). The
   * rate, note and author of an existing entry are never touched. Returns the entry id and its minutes afterwards.
   */
  async addQuickMinutes(
    tx: Db | Tx,
    input: {
      practiceId: string;
      matterId: string;
      actionId: string;
      authorPersonId: string;
      occurredOn: string;
      minutes: number;
      note: string;
      rateCents: number;
      billable: boolean;
    },
  ): Promise<{ id: string; minutes: number }> {
    const rows = await (tx as Db)
      .insert(events)
      .values({
        practiceId: input.practiceId,
        matterId: input.matterId,
        occurredOn: input.occurredOn,
        minutes: input.minutes,
        kind: "note",
        note: input.note,
        authorPersonId: input.authorPersonId,
        billable: input.billable,
        rateCents: input.rateCents,
        source: "quick",
        sourceActionId: input.actionId,
        createdBy: input.authorPersonId,
      })
      .onConflictDoUpdate({
        target: [events.sourceActionId, events.authorPersonId, events.occurredOn],
        targetWhere: sql`source = 'quick'`,
        set: { minutes: sql`${events.minutes} + excluded.minutes`, updatedAt: sql`now()` },
      })
      .returning({ id: events.id, minutes: events.minutes });
    const row = rows[0];
    if (!row) throw new Error("quick time upsert returned no row");
    return row;
  },

  /** The minutes dated `day`: the author's and the practice's (every entry of every matter, archived or not). */
  async minutesOn(
    db: Db | Tx,
    practiceId: string,
    day: string,
    personId: string,
  ): Promise<{ mine: number; office: number }> {
    const rows = await (db as Db)
      .select({
        mine: sql<number>`coalesce(sum(${events.minutes}) filter (where ${events.authorPersonId} = ${personId}), 0)::int`,
        office: sql<number>`coalesce(sum(${events.minutes}), 0)::int`,
      })
      .from(events)
      .where(and(eq(events.practiceId, practiceId), eq(events.occurredOn, day)));
    return { mine: rows[0]?.mine ?? 0, office: rows[0]?.office ?? 0 };
  },

  /** `limit` rows of one matter's timeline after the cursor (callers pass page size + 1 to see whether there is more). */
  async listTimeline(
    db: Db | Tx,
    practiceId: string,
    matterId: string,
    options: { after?: TimelineCursor; limit: number },
  ): Promise<TimelineEventRow[]> {
    const conditions: SQL[] = [eq(events.practiceId, practiceId), eq(events.matterId, matterId)];
    if (options.after) conditions.push(after(options.after));
    const rows = await (db as Db)
      .select(eventColumns)
      .from(events)
      .innerJoin(people, and(eq(people.id, events.authorPersonId), eq(people.practiceId, events.practiceId)))
      .where(and(...conditions))
      .orderBy(
        sql`${events.occurredOn} desc`,
        sql`${events.startTime} desc nulls last`,
        sql`${events.createdAt} desc`,
        sql`${events.id} desc`,
      )
      .limit(options.limit);
    return rows.map(shape);
  },

  async listLinks(db: Db | Tx, practiceId: string, eventIds: readonly string[]): Promise<EventLinkRow[]> {
    if (eventIds.length === 0) return [];
    return (db as Db)
      .select({
        id: eventLinks.id,
        eventId: eventLinks.eventId,
        url: eventLinks.url,
        label: eventLinks.label,
        kind: eventLinks.kind,
      })
      .from(eventLinks)
      .where(and(eq(eventLinks.practiceId, practiceId), inArray(eventLinks.eventId, [...eventIds])))
      // By position, then id: rows written by the previous code version after a rollback (all at 0) keep their id order.
      .orderBy(asc(eventLinks.position), asc(eventLinks.id));
  },

  async listAttachments(db: Db | Tx, practiceId: string, eventIds: readonly string[]): Promise<AttachmentRow[]> {
    if (eventIds.length === 0) return [];
    return (db as Db)
      .select({
        id: attachments.id,
        eventId: attachments.eventId,
        matterId: attachments.matterId,
        clientId: attachments.clientId,
        fileName: attachments.fileName,
        mimeType: attachments.mimeType,
        sizeBytes: attachments.sizeBytes,
        sha256: attachments.sha256,
        uploadedBy: attachments.uploadedBy,
        createdAt: attachments.createdAt,
      })
      .from(attachments)
      .where(and(eq(attachments.practiceId, practiceId), inArray(attachments.eventId, [...eventIds])))
      .orderBy(asc(attachments.createdAt), asc(attachments.id));
  },
};
