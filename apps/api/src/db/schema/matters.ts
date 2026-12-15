import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, integer, pgTable, primaryKey, text, unique, uuid } from "drizzle-orm/pg-core";
import { clients } from "./clients.js";
import { civilDate, createdAt, id, instant, practiceId, updatedAt } from "./columns.js";
import { actionStatuses, dueSources, inList, matterStatuses, offsetUnits } from "./enums.js";
import { people } from "./people.js";
import { categories, templates } from "./taxonomy.js";

// Matters, their people and named dates, step chains and steps (SPEC §3, §4.4, §4.5).

export const matters = pgTable(
  "matters",
  {
    id: id(),
    practiceId: practiceId(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    code: text("code").notNull(),
    year: integer("year").notNull(),
    seq: integer("seq").notNull(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id),
    templateId: uuid("template_id").references(() => templates.id),
    title: text("title").notNull(),
    titleSearch: text("title_search").notNull(),
    status: text("status", { enum: matterStatuses }).notNull().default("active"),
    leadPersonId: uuid("lead_person_id")
      .notNull()
      .references(() => people.id),
    counterparty: text("counterparty"),
    dropboxRef: text("dropbox_ref"),
    rateCents: integer("rate_cents"),
    openedOn: civilDate("opened_on").notNull(),
    closedOn: civilDate("closed_on"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => people.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("matters_practice_code_key").on(t.practiceId, t.code),
    index("matters_practice_status_category_idx").on(t.practiceId, t.status, t.categoryId),
    index("matters_practice_client_idx").on(t.practiceId, t.clientId),
    check("matters_status_check", inList(t.status, matterStatuses)),
    check("matters_seq_check", sql`${t.seq} > 0`),
    check("matters_rate_cents_check", sql`${t.rateCents} is null or ${t.rateCents} >= 0`),
  ],
);

/** Last issued sequence number per practice and year; matter codes are allocated with a row lock on it. */
export const matterCounters = pgTable(
  "matter_counters",
  {
    practiceId: practiceId(),
    year: integer("year").notNull(),
    lastSeq: integer("last_seq").notNull().default(0),
  },
  (t) => [
    primaryKey({ name: "matter_counters_pkey", columns: [t.practiceId, t.year] }),
    check("matter_counters_last_seq_check", sql`${t.lastSeq} >= 0`),
  ],
);

export const matterPeople = pgTable(
  "matter_people",
  {
    practiceId: practiceId(),
    matterId: uuid("matter_id")
      .notNull()
      .references(() => matters.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id),
  },
  (t) => [primaryKey({ name: "matter_people_pkey", columns: [t.matterId, t.personId] })],
);

/** A matter's named dates; `label` is a snapshot of the template anchor label, `value_on` null until known. */
export const matterAnchorDates = pgTable(
  "matter_anchor_dates",
  {
    id: id(),
    practiceId: practiceId(),
    matterId: uuid("matter_id")
      .notNull()
      .references(() => matters.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    valueOn: civilDate("value_on"),
  },
  (t) => [unique("matter_anchor_dates_matter_label_key").on(t.matterId, t.label)],
);

/** A sequence of steps on a matter, usually instantiated from a template. `version` is the optimistic lock. */
export const chains = pgTable(
  "chains",
  {
    id: id(),
    practiceId: practiceId(),
    matterId: uuid("matter_id")
      .notNull()
      .references(() => matters.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    templateId: uuid("template_id").references(() => templates.id),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    index("chains_matter_idx").on(t.matterId),
    // Target of the composite foreign key of actions (migration 0001, ADR-26): a step can only join a chain of its own matter.
    unique("chains_id_matter_key").on(t.id, t.matterId),
  ],
);

/** Steps ("βήματα"): in a chain (`position` set) or standalone (`chain_id` and `position` null). */
export const actions = pgTable(
  "actions",
  {
    id: id(),
    practiceId: practiceId(),
    matterId: uuid("matter_id")
      .notNull()
      .references(() => matters.id, { onDelete: "cascade" }),
    chainId: uuid("chain_id").references(() => chains.id, { onDelete: "cascade" }),
    position: integer("position"),
    title: text("title").notNull(),
    howNote: text("how_note"),
    ownerPersonId: uuid("owner_person_id")
      .notNull()
      .references(() => people.id),
    dueOn: civilDate("due_on"),
    isDeadline: boolean("is_deadline").notNull().default(false),
    dueSource: text("due_source", { enum: dueSources }).notNull().default("manual"),
    anchorLabel: text("anchor_label"),
    offsetValue: integer("offset_value"),
    offsetUnit: text("offset_unit", { enum: offsetUnits }),
    status: text("status", { enum: actionStatuses }).notNull().default("open"),
    doneAt: instant("done_at"),
    doneBy: uuid("done_by").references(() => people.id),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => people.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("actions_practice_status_due_idx").on(t.practiceId, t.status, t.dueOn),
    index("actions_practice_owner_status_due_idx").on(t.practiceId, t.ownerPersonId, t.status, t.dueOn),
    index("actions_matter_chain_position_idx").on(t.matterId, t.chainId, t.position),
    // Migration 0001 (ADR-26): the chain of a step belongs to the step's matter. MATCH SIMPLE, so a standalone step
    // (chain_id null) is not checked; the single-column reference above stays and cascades the same way.
    foreignKey({ name: "actions_chain_matter_fk", columns: [t.chainId, t.matterId], foreignColumns: [chains.id, chains.matterId] }).onDelete("cascade"),
    check("actions_status_check", inList(t.status, actionStatuses)),
    check("actions_due_source_check", inList(t.dueSource, dueSources)),
    check("actions_offset_unit_check", sql`${t.offsetUnit} is null or ${inList(t.offsetUnit, offsetUnits)}`),
    check("actions_offset_value_check", sql`${t.offsetValue} is null or ${t.offsetValue} >= 0`),
  ],
);
