import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, integer, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, instant, practiceId, updatedAt } from "./columns.js";
import { inList, offsetUnits, ownerModes } from "./enums.js";
import { people } from "./people.js";

// Matter categories and procedure templates (SPEC §3, §4.4).

export const categories = pgTable(
  "categories",
  {
    id: id(),
    practiceId: practiceId(),
    name: text("name").notNull(),
    groupName: text("group_name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    archived: boolean("archived").notNull().default(false),
  },
  (t) => [unique("categories_practice_name_key").on(t.practiceId, t.name)],
);

export const templates = pgTable(
  "templates",
  {
    id: id(),
    practiceId: practiceId(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    reviewedAt: instant("reviewed_at"),
    reviewedBy: uuid("reviewed_by").references(() => people.id),
    archived: boolean("archived").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("templates_practice_category_name_key").on(t.practiceId, t.categoryId, t.name)],
);

/** Named dates of a template ("Ημερομηνία επίδοσης"); a step without an anchor counts from the opening date. */
export const templateAnchors = pgTable(
  "template_anchors",
  {
    id: id(),
    practiceId: practiceId(),
    templateId: uuid("template_id")
      .notNull()
      .references(() => templates.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [unique("template_anchors_template_label_key").on(t.templateId, t.label)],
);

/**
 * Steps of a template. `(template_id, position)` is unique; the migration declares that constraint
 * DEFERRABLE INITIALLY DEFERRED (drizzle-kit has no syntax for it), so a reorder inside one transaction may pass
 * through duplicate positions and is checked at commit.
 */
export const templateSteps = pgTable(
  "template_steps",
  {
    id: id(),
    practiceId: practiceId(),
    templateId: uuid("template_id").notNull(),
    position: integer("position").notNull(),
    title: text("title").notNull(),
    howNote: text("how_note"),
    anchorId: uuid("anchor_id"),
    offsetValue: integer("offset_value").notNull().default(0),
    offsetUnit: text("offset_unit", { enum: offsetUnits }).notNull().default("days"),
    ownerMode: text("owner_mode", { enum: ownerModes }).notNull().default("lead"),
    ownerPersonId: uuid("owner_person_id").references(() => people.id),
    isDeadline: boolean("is_deadline").notNull().default(false),
  },
  (t) => [
    foreignKey({ name: "template_steps_template_id_fk", columns: [t.templateId], foreignColumns: [templates.id] }).onDelete(
      "cascade",
    ),
    foreignKey({ name: "template_steps_anchor_id_fk", columns: [t.anchorId], foreignColumns: [templateAnchors.id] }).onDelete(
      "restrict",
    ),
    unique("template_steps_template_position_key").on(t.templateId, t.position),
    check("template_steps_offset_value_check", sql`${t.offsetValue} >= 0`),
    check("template_steps_offset_unit_check", inList(t.offsetUnit, offsetUnits)),
    check("template_steps_owner_mode_check", inList(t.ownerMode, ownerModes)),
  ],
);
