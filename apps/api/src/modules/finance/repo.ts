// Data access of Οικονομικά (SPEC §3, §5). Every statement is scoped by practice_id and every join repeats it. The
// statement reads a fixed number of queries whatever the size of the practice: billable entries grouped by client,
// month, minutes and frozen rate inside the three ledger months (index `events_practice_occurred_idx`), the non-billable
// minutes of the current month, receipts per month of the six receipt months (index `payments_practice_received_idx`),
// the outstanding gross amount and the invoices issued in the ledger months. Sums come back as bigint text and are read
// with `Number` (cents stay far below 2^53).
//
// Lock order of every finance write: client row (for share, recording an invoice only) → invoice row (for update) →
// payment rows. A payment write and an invoice delete both lock the invoice row first, so they run one after the other.
import { and, asc, between, eq, inArray, sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { clients, events, invoices, matters, payments } from "../../db/schema/index.js";
import type { BillableGroupRow, InvoiceRow, LedgerInvoiceRow, NewInvoiceValues, PaymentRow } from "./service.js";

const invoiceColumns = {
  id: invoices.id,
  practiceId: invoices.practiceId,
  clientId: invoices.clientId,
  clientName: clients.name,
  clientShortName: clients.shortName,
  externalNumber: invoices.externalNumber,
  issuedOn: invoices.issuedOn,
  netCents: invoices.netCents,
  vatRateBp: invoices.vatRateBp,
  grossCents: invoices.grossCents,
  note: invoices.note,
  createdBy: invoices.createdBy,
  createdAt: invoices.createdAt,
};

const paymentColumns = {
  id: payments.id,
  practiceId: payments.practiceId,
  invoiceId: payments.invoiceId,
  receivedOn: payments.receivedOn,
  amountCents: payments.amountCents,
  createdBy: payments.createdBy,
  createdAt: payments.createdAt,
};

/** The paid sum of each invoice of the practice, as a subquery joined on `invoice_id`. */
function paidSums(db: Db | Tx, practiceId: string) {
  return (db as Db)
    .select({ invoiceId: payments.invoiceId, paid: sql<string>`sum(${payments.amountCents})`.as("paid") })
    .from(payments)
    .where(eq(payments.practiceId, practiceId))
    .groupBy(payments.invoiceId)
    .as("paid_sums");
}

export const financeRepo = {
  // --- statement ----------------------------------------------------------------------------------------------------

  /** Billable entries (billable, minutes > 0) dated `from`..`to`, grouped by client, month, minutes and rate. */
  async billableGroups(db: Db | Tx, practiceId: string, from: string, to: string): Promise<BillableGroupRow[]> {
    const month = sql<string>`to_char(${events.occurredOn}, 'YYYY-MM')`;
    const rows = await (db as Db)
      .select({
        clientId: matters.clientId,
        clientName: clients.name,
        clientShortName: clients.shortName,
        month,
        minutes: events.minutes,
        rateCents: events.rateCents,
        entries: sql<string>`count(*)`,
      })
      .from(events)
      .innerJoin(matters, and(eq(matters.id, events.matterId), eq(matters.practiceId, events.practiceId)))
      .innerJoin(clients, and(eq(clients.id, matters.clientId), eq(clients.practiceId, matters.practiceId)))
      .where(
        and(
          eq(events.practiceId, practiceId),
          eq(events.billable, true),
          sql`${events.minutes} > 0`,
          between(events.occurredOn, from, to),
        ),
      )
      .groupBy(matters.clientId, clients.name, clients.shortName, month, events.minutes, events.rateCents);
    return rows.map((r) => ({ ...r, entries: Number(r.entries) }));
  },

  /** Minutes of non-billable entries dated `from`..`to`. */
  async nonBillableMinutes(db: Db | Tx, practiceId: string, from: string, to: string): Promise<number> {
    const rows = await (db as Db)
      .select({ minutes: sql<string>`coalesce(sum(${events.minutes}), 0)` })
      .from(events)
      .where(and(eq(events.practiceId, practiceId), eq(events.billable, false), between(events.occurredOn, from, to)));
    return Number(rows[0]?.minutes ?? 0);
  },

  /** Received cents per civil month of `received_on`, for payments received `from`..`to`. */
  async receiptsByMonth(db: Db | Tx, practiceId: string, from: string, to: string): Promise<Array<{ month: string; cents: number }>> {
    const month = sql<string>`to_char(${payments.receivedOn}, 'YYYY-MM')`;
    const rows = await (db as Db)
      .select({ month, cents: sql<string>`sum(${payments.amountCents})` })
      .from(payments)
      .where(and(eq(payments.practiceId, practiceId), between(payments.receivedOn, from, to)))
      .groupBy(month);
    return rows.map((r) => ({ month: r.month, cents: Number(r.cents) }));
  },

  /** Gross amount still open over every recorded invoice of the practice. */
  async outstandingGross(db: Db | Tx, practiceId: string): Promise<number> {
    const paid = paidSums(db, practiceId);
    const rows = await (db as Db)
      .select({
        open: sql<string>`coalesce(sum(greatest(${invoices.grossCents} - coalesce(${paid.paid}, 0), 0)), 0)`,
      })
      .from(invoices)
      .leftJoin(paid, eq(paid.invoiceId, invoices.id))
      .where(eq(invoices.practiceId, practiceId));
    return Number(rows[0]?.open ?? 0);
  },

  /** Invoices issued `from`..`to`, with their paid sums. */
  async invoicesIssuedBetween(db: Db | Tx, practiceId: string, from: string, to: string): Promise<LedgerInvoiceRow[]> {
    const paid = paidSums(db, practiceId);
    const rows = await (db as Db)
      .select({
        id: invoices.id,
        clientId: invoices.clientId,
        externalNumber: invoices.externalNumber,
        issuedOn: invoices.issuedOn,
        grossCents: invoices.grossCents,
        paidCents: sql<string>`coalesce(${paid.paid}, 0)`,
      })
      .from(invoices)
      .leftJoin(paid, eq(paid.invoiceId, invoices.id))
      .where(and(eq(invoices.practiceId, practiceId), between(invoices.issuedOn, from, to)));
    return rows.map((r) => ({ ...r, paidCents: Number(r.paidCents) }));
  },

  // --- invoices and payments ----------------------------------------------------------------------------------------

  /** Invoices of the practice (of one client when given), with client names, newest issue date first. */
  async listInvoices(db: Db | Tx, practiceId: string, clientId?: string): Promise<InvoiceRow[]> {
    const conditions = [eq(invoices.practiceId, practiceId)];
    if (clientId) conditions.push(eq(invoices.clientId, clientId));
    return (db as Db)
      .select(invoiceColumns)
      .from(invoices)
      .innerJoin(clients, and(eq(clients.id, invoices.clientId), eq(clients.practiceId, invoices.practiceId)))
      .where(and(...conditions))
      .orderBy(sql`${invoices.issuedOn} desc`, sql`${invoices.externalNumber} desc`, asc(invoices.id));
  },

  /** Payments of the given invoices (one query for the whole list). */
  async paymentsOf(db: Db | Tx, practiceId: string, invoiceIds: readonly string[]): Promise<PaymentRow[]> {
    if (invoiceIds.length === 0) return [];
    return (db as Db)
      .select(paymentColumns)
      .from(payments)
      .where(and(eq(payments.practiceId, practiceId), inArray(payments.invoiceId, [...invoiceIds])))
      .orderBy(asc(payments.receivedOn), asc(payments.createdAt), asc(payments.id));
  },

  /** One invoice with its client names, or null (another practice's invoice is null too). */
  async getInvoice(db: Db | Tx, practiceId: string, invoiceId: string): Promise<InvoiceRow | null> {
    const rows = await (db as Db)
      .select(invoiceColumns)
      .from(invoices)
      .innerJoin(clients, and(eq(clients.id, invoices.clientId), eq(clients.practiceId, invoices.practiceId)))
      .where(and(eq(invoices.practiceId, practiceId), eq(invoices.id, invoiceId)))
      .limit(1);
    return rows[0] ?? null;
  },

  /** Locks the invoice row (`for update`) and returns its id, client and gross amount, or null. */
  async lockInvoice(
    tx: Tx,
    practiceId: string,
    invoiceId: string,
  ): Promise<{ id: string; clientId: string; grossCents: number } | null> {
    const rows = await tx
      .select({ id: invoices.id, clientId: invoices.clientId, grossCents: invoices.grossCents })
      .from(invoices)
      .where(and(eq(invoices.practiceId, practiceId), eq(invoices.id, invoiceId)))
      .for("update");
    return rows[0] ?? null;
  },

  /** Paid sum of one invoice (call with the invoice row locked). */
  async paidCents(tx: Tx, practiceId: string, invoiceId: string): Promise<number> {
    const rows = await tx
      .select({ paid: sql<string>`coalesce(sum(${payments.amountCents}), 0)` })
      .from(payments)
      .where(and(eq(payments.practiceId, practiceId), eq(payments.invoiceId, invoiceId)));
    return Number(rows[0]?.paid ?? 0);
  },

  /** Locks the client row (`for share`), so the client cannot be deleted under a new invoice; null when unknown. */
  async lockClientShared(tx: Tx, practiceId: string, clientId: string): Promise<{ id: string } | null> {
    const rows = await tx
      .select({ id: clients.id })
      .from(clients)
      .where(and(eq(clients.practiceId, practiceId), eq(clients.id, clientId)))
      .for("share");
    return rows[0] ?? null;
  },

  /**
   * Inserts an invoice; null when the practice already records that number (the unique key decides, so two parallel
   * requests with one number cannot both succeed and neither fails with a database error).
   */
  async insertInvoice(tx: Tx, practiceId: string, createdBy: string, values: NewInvoiceValues): Promise<{ id: string } | null> {
    const rows = await tx
      .insert(invoices)
      .values({ practiceId, createdBy, ...values })
      .onConflictDoNothing({ target: [invoices.practiceId, invoices.externalNumber] })
      .returning({ id: invoices.id });
    return rows[0] ?? null;
  },

  async insertPayment(
    tx: Tx,
    practiceId: string,
    createdBy: string,
    values: { invoiceId: string; receivedOn: string; amountCents: number },
  ): Promise<{ id: string }> {
    const rows = await tx.insert(payments).values({ practiceId, createdBy, ...values }).returning({ id: payments.id });
    return rows[0] as { id: string };
  },

  /** The invoice a payment belongs to (no lock: the caller locks the invoice, then the payment). */
  async invoiceOfPayment(db: Db | Tx, practiceId: string, paymentId: string): Promise<string | null> {
    const rows = await (db as Db)
      .select({ invoiceId: payments.invoiceId })
      .from(payments)
      .where(and(eq(payments.practiceId, practiceId), eq(payments.id, paymentId)))
      .limit(1);
    return rows[0]?.invoiceId ?? null;
  },

  /** Deletes one payment of a locked invoice; false when it is gone (deleted in between). */
  async deletePayment(tx: Tx, practiceId: string, invoiceId: string, paymentId: string): Promise<boolean> {
    const rows = await tx
      .delete(payments)
      .where(and(eq(payments.practiceId, practiceId), eq(payments.invoiceId, invoiceId), eq(payments.id, paymentId)))
      .returning({ id: payments.id });
    return rows.length > 0;
  },

  /** Deletes a locked invoice and its payments; returns how many payments went with it. */
  async deleteInvoice(tx: Tx, practiceId: string, invoiceId: string): Promise<number> {
    const removed = await tx
      .delete(payments)
      .where(and(eq(payments.practiceId, practiceId), eq(payments.invoiceId, invoiceId)))
      .returning({ id: payments.id });
    await tx.delete(invoices).where(and(eq(invoices.practiceId, practiceId), eq(invoices.id, invoiceId)));
    return removed.length;
  },

  // --- client export and deletion (consumed by the privacy module, T-24) ----------------------------------------------

  /** Every invoice and payment of one client (for the client export). */
  async listForClient(db: Db | Tx, practiceId: string, clientId: string): Promise<{ invoices: InvoiceRow[]; payments: PaymentRow[] }> {
    const rows = await financeRepo.listInvoices(db, practiceId, clientId);
    const paid = await financeRepo.paymentsOf(db, practiceId, rows.map((r) => r.id));
    return { invoices: rows, payments: paid };
  },

  /**
   * Deletes every invoice of one client and their payments inside the caller's transaction (client deletion); returns
   * the number of invoices removed. The invoice rows are locked first (in id order), then their payments removed, so a
   * payment being recorded on one of them finishes before or fails after, never in between.
   */
  async deleteForClient(tx: Tx, practiceId: string, clientId: string): Promise<number> {
    const locked = await tx
      .select({ id: invoices.id })
      .from(invoices)
      .where(and(eq(invoices.practiceId, practiceId), eq(invoices.clientId, clientId)))
      .orderBy(asc(invoices.id))
      .for("update");
    if (locked.length === 0) return 0;
    const ids = locked.map((r) => r.id);
    await tx.delete(payments).where(and(eq(payments.practiceId, practiceId), inArray(payments.invoiceId, ids)));
    const removed = await tx
      .delete(invoices)
      .where(and(eq(invoices.practiceId, practiceId), inArray(invoices.id, ids)))
      .returning({ id: invoices.id });
    return removed.length;
  },
};
