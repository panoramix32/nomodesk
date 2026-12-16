import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, practiceId } from "./columns.js";
import { events } from "./events.js";
import { people } from "./people.js";

/** The route keys that honour the Idempotency-Key header (`idempotent: true` in the contract, SPEC §5.5). */
export const idempotentRouteKeys = ["actionQuickTime", "eventCreate"] as const;

// Answers stored under an Idempotency-Key (SPEC §3, §4.2, migration 0002, ADR-37). A request claims its key with the
// three answer columns null and fills them in the same transaction before COMMIT; the deferred constraint trigger
// `idempotency_keys_complete` (hand-written at the end of 0002) fails every COMMIT that would leave one of them null,
// so a committed row always holds a complete answer. The stored body of an entry create holds its note (PII class P):
// it goes with the entry (event_id cascades from events, which cascade from matters, which a client deletion
// removes) and the hourly `idempotency.cleanup` deletes rows older than 24 hours on the database clock.
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    id: id(),
    practiceId: practiceId(),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id),
    routeKey: text("route_key", { enum: idempotentRouteKeys }).notNull(),
    key: text("key").notNull(),
    /** SHA-256 hex of the route key, the path parameters and the validated body with sorted keys. */
    requestHash: text("request_hash").notNull(),
    responseStatus: integer("response_status"),
    responseBody: jsonb("response_body"),
    eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("idempotency_keys_scope_key").on(t.practiceId, t.personId, t.routeKey, t.key),
    index("idempotency_keys_created_idx").on(t.createdAt),
    check("idempotency_keys_route_key_check", sql`${t.routeKey} in ('actionQuickTime', 'eventCreate')`),
    check("idempotency_keys_key_check", sql`${t.key} ~ '^[A-Za-z0-9_-]{16,64}$'`),
    check("idempotency_keys_request_hash_check", sql`${t.requestHash} ~ '^[0-9a-f]{64}$'`),
    check("idempotency_keys_response_status_check", sql`${t.responseStatus} in (200, 201)`),
  ],
);
