// Finance writes inside the caller's transaction (SPEC §3.1, §5, §6.1). The route opens the transaction and records the
// audit row in it, so a write and its row commit or roll back together. Lock order, the same on every path: client row
// (for share, recording an invoice) → invoice row (for update) → payment rows. Recording a payment, deleting a payment and
// deleting an invoice all lock the invoice row first, so two payments posted at once are judged one after the other
// against the same paid sum, and a payment cannot land on an invoice that is being deleted.
import { PROBLEM_CODES, type Invoice } from "@nomodesk/shared";
import type { Tx } from "../../db/client.js";
import { problem } from "../../lib/problem.js";
import type { AuthContext } from "../../lib/types.js";
import { financeRepo } from "./repo.js";
import { assertPaymentFits, buildNewInvoice, duplicateNumber, toInvoice, type NewInvoiceInput, type NewInvoiceValues } from "./service.js";

const notFound = () => problem(404, PROBLEM_CODES.notFound);

/** The whole invoice as the contract answers it, read inside the transaction. */
async function invoiceAnswer(tx: Tx, practiceId: string, invoiceId: string): Promise<Invoice> {
  const row = await financeRepo.getInvoice(tx, practiceId, invoiceId);
  if (!row) throw notFound();
  return toInvoice(row, await financeRepo.paymentsOf(tx, practiceId, [invoiceId]));
}

export const financeWrites = {
  /** Records an invoice: 404 for a client the practice does not have, 409 `invoice.duplicate-number` for a used number. */
  async recordInvoice(tx: Tx, auth: AuthContext, input: NewInvoiceInput): Promise<{ invoice: Invoice; values: NewInvoiceValues }> {
    const client = await financeRepo.lockClientShared(tx, auth.practiceId, input.clientId);
    if (!client) throw notFound();
    const values = buildNewInvoice(input);
    const inserted = await financeRepo.insertInvoice(tx, auth.practiceId, auth.personId, values);
    if (!inserted) throw duplicateNumber();
    return { invoice: await invoiceAnswer(tx, auth.practiceId, inserted.id), values };
  },

  /**
   * Records a payment on a locked invoice: 404 for an unknown invoice, 400 `payment.exceeds-balance` when the amount is
   * larger than the open balance (an invoice already paid in full takes no payment at all).
   */
  async recordPayment(
    tx: Tx,
    auth: AuthContext,
    invoiceId: string,
    input: { receivedOn: string; amountCents: number },
  ): Promise<{ invoice: Invoice; paymentId: string; clientId: string }> {
    const invoice = await financeRepo.lockInvoice(tx, auth.practiceId, invoiceId);
    if (!invoice) throw notFound();
    const paid = await financeRepo.paidCents(tx, auth.practiceId, invoiceId);
    assertPaymentFits(invoice.grossCents, paid, input.amountCents);
    const payment = await financeRepo.insertPayment(tx, auth.practiceId, auth.personId, {
      invoiceId,
      receivedOn: input.receivedOn,
      amountCents: input.amountCents,
    });
    return { invoice: await invoiceAnswer(tx, auth.practiceId, invoiceId), paymentId: payment.id, clientId: invoice.clientId };
  },

  /** Deletes a payment (admin; the route level is checked before the handler): invoice row first, then the payment. */
  async deletePayment(tx: Tx, auth: AuthContext, paymentId: string): Promise<{ invoiceId: string; clientId: string }> {
    const invoiceId = await financeRepo.invoiceOfPayment(tx, auth.practiceId, paymentId);
    if (!invoiceId) throw notFound();
    const invoice = await financeRepo.lockInvoice(tx, auth.practiceId, invoiceId);
    if (!invoice) throw notFound();
    const removed = await financeRepo.deletePayment(tx, auth.practiceId, invoiceId, paymentId);
    if (!removed) throw notFound();
    return { invoiceId, clientId: invoice.clientId };
  },

  /** Deletes an invoice and its payments (admin). Returns the client and how many payments went with it. */
  async deleteInvoice(tx: Tx, auth: AuthContext, invoiceId: string): Promise<{ clientId: string; paymentCount: number }> {
    const invoice = await financeRepo.lockInvoice(tx, auth.practiceId, invoiceId);
    if (!invoice) throw notFound();
    const paymentCount = await financeRepo.deleteInvoice(tx, auth.practiceId, invoiceId);
    return { clientId: invoice.clientId, paymentCount };
  },
};
