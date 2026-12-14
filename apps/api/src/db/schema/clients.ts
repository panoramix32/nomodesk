import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, practiceId, updatedAt } from "./columns.js";
import { clientTypes, inList } from "./enums.js";
import { people } from "./people.js";

// Clients (PII class I). `name_search` is the normalised name used for lookup and Greek sorting (no ICU collation).
export const clients = pgTable(
  "clients",
  {
    id: id(),
    practiceId: practiceId(),
    name: text("name").notNull(),
    shortName: text("short_name"),
    type: text("type", { enum: clientTypes }).notNull(),
    taxId: text("tax_id"),
    city: text("city"),
    contactName: text("contact_name"),
    phone: text("phone"),
    email: text("email"),
    dropboxRef: text("dropbox_ref"),
    clientSince: integer("client_since"),
    nameSearch: text("name_search").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => people.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("clients_practice_name_search_idx").on(t.practiceId, t.nameSearch),
    check("clients_type_check", inList(t.type, clientTypes)),
    check("clients_tax_id_check", sql`${t.taxId} is null or ${t.taxId} ~ '^[0-9]{9}$'`),
    check("clients_client_since_check", sql`${t.clientSince} is null or ${t.clientSince} between 1900 and 2999`),
  ],
);
