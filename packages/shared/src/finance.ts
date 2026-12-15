// Finance: statement, recorded invoices and payments (SPEC §3.1, §5). Invoices are issued in the accounting program
// and only recorded here.
import { z } from "zod";
import {
  AMOUNT_TOO_LARGE,
  Cents,
  FIELD_LIMITS,
  Id,
  Instant,
  IsoDate,
  InvoiceStatus,
  MAX_STORED_CENTS,
  optionalText,
  requiredText,
  storedCents,
} from "./common.js";
import { grossCents } from "./domain/money.js";

const L = FIELD_LIMITS;
/** A calendar month `YYYY-MM`. */
export const YearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const PaymentSchema = z.object({
  id: Id,
  invoiceId: Id,
  receivedOn: IsoDate,
  amountCents: Cents,
  createdAt: Instant,
});
export type Payment = z.infer<typeof PaymentSchema>;

export const InvoiceSchema = z.object({
  id: Id,
  clientId: Id,
  clientName: z.string(),
  clientShortName: z.string().nullable(),
  externalNumber: z.string(),
  issuedOn: IsoDate,
  netCents: Cents,
  vatRateBp: z.number().int().min(0),
  grossCents: Cents,
  /** Sum of the payments. */
  paidCents: Cents,
  /** Derived: unpaid, partial or paid. */
  status: InvoiceStatus,
  note: z.string().nullable(),
  payments: z.array(PaymentSchema),
  createdAt: Instant,
});
export type Invoice = z.infer<typeof InvoiceSchema>;

export const InvoiceListQuery = z.strictObject({
  clientId: Id.optional(),
});
export type InvoiceListQuery = z.infer<typeof InvoiceListQuery>;

/** Newest issue date first. */
export const InvoiceListResponse = z.object({
  invoices: z.array(InvoiceSchema),
});
export type InvoiceListResponse = z.infer<typeof InvoiceListResponse>;

/**
 * Recording an invoice. The net amount is bounded on the pair (net, VAT rate): the gross that the API stores,
 * `grossCents(netCents, vatRateBp)`, must fit the integer column, so a net that would overflow it answers 400 on
 * `netCents` with `amount.too-large` instead of a 500 at insert. At the default 24 % the largest net is
 * 1 731 841 651 cents; at the highest allowed rate (100 %) it is 1 073 741 823.
 */
export const RecordInvoiceRequest = z
  .strictObject({
    clientId: Id,
    externalNumber: requiredText(L.invoiceNumber),
    issuedOn: IsoDate,
    netCents: storedCents(1),
    vatRateBp: z.number().int().min(0).max(10_000).default(2400),
    /** The invoice note is one of the three multi-line free texts (SPEC §5.2). */
    note: optionalText(L.invoiceNote, { multiline: true }),
  })
  .superRefine((value, ctx) => {
    const { netCents, vatRateBp } = value;
    // Only a pair that passed its own field checks is judged here, so one fault is never reported twice.
    if (!Number.isInteger(netCents) || netCents < 1 || netCents > MAX_STORED_CENTS) return;
    if (!Number.isInteger(vatRateBp) || vatRateBp < 0 || vatRateBp > 10_000) return;
    if (grossCents(netCents, vatRateBp) > MAX_STORED_CENTS) {
      ctx.addIssue({ code: "custom", path: ["netCents"], message: AMOUNT_TOO_LARGE, params: { code: AMOUNT_TOO_LARGE } });
    }
  });
export type RecordInvoiceRequest = z.input<typeof RecordInvoiceRequest>;

/** A payment larger than the open balance answers 400 `payment.exceeds-balance`. */
export const RecordPaymentRequest = z.strictObject({
  receivedOn: IsoDate,
  amountCents: storedCents(1),
});
export type RecordPaymentRequest = z.infer<typeof RecordPaymentRequest>;

export const MonthTime = z.object({
  month: YearMonth,
  billableMinutes: z.number().int().min(0),
  billableAmountCents: Cents,
});
export type MonthTime = z.infer<typeof MonthTime>;

export const FinanceStatementResponse = z.object({
  /** The current month (Athens) and its running figures. */
  month: YearMonth,
  current: z.object({
    billableMinutes: z.number().int().min(0),
    billableAmountCents: Cents,
    nonBillableMinutes: z.number().int().min(0),
    receiptsCents: Cents,
    /** Gross amount still open over all recorded invoices. */
    outstandingGrossCents: Cents,
  }),
  /** Billable time per client over the current month and the two before it, oldest month first. */
  ledger: z.object({
    months: z.array(YearMonth),
    totals: z.array(MonthTime),
    /** Clients with billable time in at least one of the months. */
    clients: z.array(
      z.object({
        clientId: Id,
        clientName: z.string(),
        clientShortName: z.string().nullable(),
        months: z.array(MonthTime),
        /** Invoices of the client issued in those months. */
        invoices: z.array(
          z.object({
            id: Id,
            externalNumber: z.string(),
            issuedOn: IsoDate,
            grossCents: Cents,
            status: InvoiceStatus,
          }),
        ),
      }),
    ),
  }),
  /** Receipts per month for the current month and the five before it, oldest first. */
  receipts: z.array(
    z.object({
      month: YearMonth,
      cents: Cents,
      /** True for the current, still running month. */
      partial: z.boolean(),
    }),
  ),
});
export type FinanceStatementResponse = z.infer<typeof FinanceStatementResponse>;
