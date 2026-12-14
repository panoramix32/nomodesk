import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

// The tenant root (SPEC §3). v1 runs one practice; every business table references this one.
export const practices = pgTable("practices", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  timezone: text("timezone").notNull().default("Europe/Athens"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});
