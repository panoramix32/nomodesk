import { sql } from "drizzle-orm";
import { check, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, instant, practiceId } from "./columns.js";
import { people } from "./people.js";

// Per-user iCal feed (SPEC §4.10). The feed token is a credential: only its SHA-256 hex digest is stored, and the
// CHECK on `token_hash` refuses anything else, so a token in clear (43 base64url characters) cannot land here.
// One feed per person; removing the person removes the feed.
export const calendarFeeds = pgTable(
  "calendar_feeds",
  {
    id: id(),
    practiceId: practiceId(),
    personId: uuid("person_id")
      .notNull()
      .unique("calendar_feeds_person_id_key")
      .references(() => people.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique("calendar_feeds_token_hash_key"),
    createdAt: createdAt(),
    lastUsedAt: instant("last_used_at"),
  },
  (t) => [check("calendar_feeds_token_hash_check", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`)],
);
