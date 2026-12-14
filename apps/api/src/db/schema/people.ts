import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, text } from "drizzle-orm/pg-core";
import { authUser } from "./auth.js";
import { createdAt, id, instant, practiceId, updatedAt } from "./columns.js";
import { inList, personKinds } from "./enums.js";

// Staff users (kind `user`, linked to a Better Auth login) and external associates (kind `external`, no login).
export const people = pgTable(
  "people",
  {
    id: id(),
    practiceId: practiceId(),
    kind: text("kind", { enum: personKinds }).notNull(),
    fullName: text("full_name").notNull(),
    initials: text("initials").notNull(),
    roleTitle: text("role_title"),
    office: text("office"),
    email: text("email"),
    defaultRateCents: integer("default_rate_cents").notNull().default(0),
    isAdmin: boolean("is_admin").notNull().default(false),
    active: boolean("active").notNull().default(true),
    authUserId: text("auth_user_id")
      .unique()
      .references(() => authUser.id, { onDelete: "set null" }),
    readySeenAt: instant("ready_seen_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("people_practice_kind_active_idx").on(t.practiceId, t.kind, t.active),
    check("people_kind_check", inList(t.kind, personKinds)),
    check("people_initials_check", sql`char_length(${t.initials}) between 1 and 4`),
    check("people_default_rate_cents_check", sql`${t.defaultRateCents} >= 0`),
  ],
);
