import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { clients } from "./clients.js";
import { civilDate, createdAt, id, practiceId } from "./columns.js";
import { people } from "./people.js";

// Recorded invoices and payments (fixed decision 6). Money is integer cents; VAT in basis points (2400 = 24 %).
// Invoice status (unpaid, partial, paid) is derived from the payments, never stored (SPEC §3.1).

export const invoices = pgTable(
  "invoices",
  {
    id: id(),
    practiceId: practiceId(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    externalNumber: text("external_number").notNull(),
    issuedOn: civilDate("issued_on").notNull(),
    netCents: integer("net_cents").notNull(),
    vatRateBp: integer("vat_rate_bp").notNull().default(2400),
    grossCents: integer("gross_cents").notNull(),
    note: text("note"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => people.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("invoices_practice_external_number_key").on(t.practiceId, t.externalNumber),
    index("invoices_practice_client_idx").on(t.practiceId, t.clientId),
    check("invoices_external_number_check", sql`char_length(${t.externalNumber}) between 1 and 40`),
    check("invoices_net_cents_check", sql`${t.netCents} > 0`),
    check("invoices_vat_rate_bp_check", sql`${t.vatRateBp} between 0 and 10000`),
    check("invoices_gross_cents_check", sql`${t.grossCents} >= ${t.netCents}`),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: id(),
    practiceId: practiceId(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    receivedOn: civilDate("received_on").notNull(),
    amountCents: integer("amount_cents").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => people.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("payments_practice_received_idx").on(t.practiceId, t.receivedOn),
    check("payments_amount_cents_check", sql`${t.amountCents} > 0`),
  ],
);
