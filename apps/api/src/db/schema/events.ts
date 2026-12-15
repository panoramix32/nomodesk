import { sql } from "drizzle-orm";
import { bigint, boolean, check, index, integer, pgTable, text, time, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { clients } from "./clients.js";
import { civilDate, createdAt, id, practiceId, updatedAt } from "./columns.js";
import { eventKinds, eventSources, inList, linkKinds } from "./enums.js";
import { actions, matters } from "./matters.js";
import { people } from "./people.js";

// Timeline entries, their links and their files (SPEC §3, §4.2, §4.6, §8).

export const events = pgTable(
  "events",
  {
    id: id(),
    practiceId: practiceId(),
    matterId: uuid("matter_id")
      .notNull()
      .references(() => matters.id, { onDelete: "cascade" }),
    occurredOn: civilDate("occurred_on").notNull(),
    startTime: time("start_time"),
    endTime: time("end_time"),
    minutes: integer("minutes").notNull().default(0),
    kind: text("kind", { enum: eventKinds }).notNull(),
    note: text("note"),
    authorPersonId: uuid("author_person_id")
      .notNull()
      .references(() => people.id),
    billable: boolean("billable").notNull().default(true),
    rateCents: integer("rate_cents").notNull().default(0),
    source: text("source", { enum: eventSources }).notNull().default("composer"),
    sourceActionId: uuid("source_action_id").references(() => actions.id, { onDelete: "set null" }),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => people.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("events_matter_occurred_idx").on(t.matterId, t.occurredOn.desc(), t.startTime.desc()),
    index("events_practice_occurred_idx").on(t.practiceId, t.occurredOn),
    // One-click time (+15′/+30′) adds to the same row: one quick event per step, author and day.
    uniqueIndex("events_quick_unique_idx")
      .on(t.sourceActionId, t.authorPersonId, t.occurredOn)
      .where(sql`source = 'quick'`),
    check("events_minutes_check", sql`${t.minutes} between 0 and 1440`),
    check("events_times_check", sql`(${t.startTime} is null) = (${t.endTime} is null)`),
    check("events_kind_check", inList(t.kind, eventKinds)),
    check("events_source_check", inList(t.source, eventSources)),
    check("events_note_check", sql`${t.note} is null or char_length(${t.note}) <= 10000`),
    check("events_rate_cents_check", sql`${t.rateCents} >= 0`),
  ],
);

export const eventLinks = pgTable(
  "event_links",
  {
    id: id(),
    practiceId: practiceId(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    label: text("label"),
    kind: text("kind", { enum: linkKinds }).notNull().default("other"),
    /** Order of the links of one entry, from 0 (migration 0001, ADR-26). Read `order by position, id`. */
    position: integer("position").notNull().default(0),
  },
  (t) => [
    index("event_links_event_idx").on(t.eventId),
    check("event_links_url_check", sql`char_length(${t.url}) between 1 and 2048`),
    check("event_links_kind_check", inList(t.kind, linkKinds)),
    check("event_links_position_check", sql`${t.position} >= 0`),
  ],
);

/** Uploaded files. `storage_key` is the object key in S3 (scoped by practice); bytes never live in Postgres. */
export const attachments = pgTable(
  "attachments",
  {
    id: id(),
    practiceId: practiceId(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    matterId: uuid("matter_id")
      .notNull()
      .references(() => matters.id, { onDelete: "cascade" }),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    uploadedBy: uuid("uploaded_by")
      .notNull()
      .references(() => people.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("attachments_event_idx").on(t.eventId),
    index("attachments_practice_idx").on(t.practiceId),
    check("attachments_file_name_check", sql`char_length(${t.fileName}) between 1 and 255`),
    check("attachments_size_bytes_check", sql`${t.sizeBytes} >= 0`),
    check("attachments_sha256_check", sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
  ],
);
