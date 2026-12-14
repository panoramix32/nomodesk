import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { id, instant, practiceId } from "./columns.js";

// Audit log (SPEC §7). Immutable: the migration adds a trigger that rejects every UPDATE and one that rejects a DELETE
// of a row whose `at` is younger than the database's now() minus 24 months (retention runs on the database clock,
// never on FIXED_NOW). Actor, client, matter and entity ids are plain columns, never foreign keys, so deleting a client
// or a person keeps its audit trail. The only reference is practice_id -> practices (AC-DATA-1 requires it on every
// business table; practices are never deleted). `meta` holds changed field names and counts only.
export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    practiceId: practiceId(),
    at: instant("at").notNull().defaultNow(),
    actorPersonId: uuid("actor_person_id"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    clientId: uuid("client_id"),
    matterId: uuid("matter_id"),
    ip: text("ip"),
    requestId: text("request_id"),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  },
  (t) => [
    index("audit_log_practice_at_idx").on(t.practiceId, t.at.desc()),
    index("audit_log_practice_client_at_idx").on(t.practiceId, t.clientId, t.at.desc()),
    index("audit_log_practice_actor_at_idx").on(t.practiceId, t.actorPersonId, t.at.desc()),
  ],
);
