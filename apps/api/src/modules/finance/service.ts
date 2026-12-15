// Οικονομικά, framework-free (SPEC §3.1, §4.3, §5, ADR-12): the computed statement, the shape of a recorded invoice and
// the payment ceiling. Money is integer cents everywhere: an event's amount is `eventAmountCents(minutes, rate)` (round
// half up per event) and every total is a plain sum of those rounded amounts, never a rounded sum of raw values. Months
// are civil months `YYYY-MM`: the business date is the Athens civil date of the clock and stored dates (`occurred_on`,
// `received_on`, `issued_on`) are civil dates, so a month is the first seven characters of a date. Invoice status is
// derived from the payments, never stored.
import {
  eventAmountCents,
  grossCents,
  invoiceStatus,
  PROBLEM_CODES,
  sortByNameGreekFirst,
  type FinanceStatementResponse,
  type Invoice,
  type MonthTime,
  type Payment,
} from "@nomodesk/shared";
import { problem, type AppError } from "../../lib/problem.js";

/** The ledger covers the current month and the two before it. */
export const LEDGER_MONTHS = 3;
/** Receipts cover the current month and the five before it. */
export const RECEIPT_MONTHS = 6;

// ---------------------------------------------------------------------------------------------------------------------
// Months
// ---------------------------------------------------------------------------------------------------------------------

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** The civil month `YYYY-MM` of a civil date `YYYY-MM-DD`. */
export const monthOfDate = (date: string): string => date.slice(0, 7);

/** `month` moved by `offset` months (negative: earlier). */
export function shiftMonth(month: string, offset: number): string {
  const match = MONTH.exec(month);
  if (!match || !Number.isInteger(offset)) throw new RangeError(`Not a month or an integer offset: ${month}, ${offset}`);
  const index = Number(match[1]) * 12 + (Number(match[2]) - 1) + offset;
  const year = Math.floor(index / 12);
  return `${String(year).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** The `count` months that end with `current`, oldest first. */
export function monthsEndingWith(current: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => shiftMonth(current, i - (count - 1)));
}

/** The last civil date of a month. */
export function lastDayOf(month: string): string {
  const next = shiftMonth(month, 1);
  const [year, mon] = next.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(year, mon - 1, 1) - 86_400_000);
  return last.toISOString().slice(0, 10);
}

/** The inclusive civil-date range of the months `first`..`last`. */
export function dateRangeOf(first: string, last: string): { from: string; to: string } {
  return { from: `${first}-01`, to: lastDayOf(last) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Rows (what the repo returns)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Billable entries grouped by client, month, minutes and frozen rate, with how many entries share them. Grouping on
 * minutes and rate keeps the rows bounded while every entry is still priced on its own (`eventAmountCents` × count).
 */
export interface BillableGroupRow {
  clientId: string;
  clientName: string;
  clientShortName: string | null;
  month: string;
  minutes: number;
  rateCents: number;
  entries: number;
}

export interface LedgerInvoiceRow {
  id: string;
  clientId: string;
  externalNumber: string;
  issuedOn: string;
  grossCents: number;
  paidCents: number;
}

export interface InvoiceRow {
  id: string;
  practiceId: string;
  clientId: string;
  clientName: string;
  clientShortName: string | null;
  externalNumber: string;
  issuedOn: string;
  netCents: number;
  vatRateBp: number;
  grossCents: number;
  note: string | null;
  createdBy: string;
  createdAt: Date;
}

export interface PaymentRow {
  id: string;
  practiceId: string;
  invoiceId: string;
  receivedOn: string;
  amountCents: number;
  createdBy: string;
  createdAt: Date;
}

// ---------------------------------------------------------------------------------------------------------------------
// Invoices and payments
// ---------------------------------------------------------------------------------------------------------------------

/** Payments of one invoice in the order they were received (then recorded). */
export function comparePayments(a: PaymentRow, b: PaymentRow): number {
  if (a.receivedOn !== b.receivedOn) return a.receivedOn < b.receivedOn ? -1 : 1;
  return a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Newest issue date first, then the higher number first (the order of `GET /invoices`). */
export function compareInvoices(a: { issuedOn: string; externalNumber: string; id: string }, b: typeof a): number {
  if (a.issuedOn !== b.issuedOn) return a.issuedOn < b.issuedOn ? 1 : -1;
  if (a.externalNumber !== b.externalNumber) return a.externalNumber < b.externalNumber ? 1 : -1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function sumCents(values: readonly number[]): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

export function toPayment(row: PaymentRow): Payment {
  return {
    id: row.id,
    invoiceId: row.invoiceId,
    receivedOn: row.receivedOn,
    amountCents: row.amountCents,
    createdAt: row.createdAt.toISOString(),
  };
}

/** The contract shape of an invoice with its payments; `paidCents` and `status` are derived here. */
export function toInvoice(row: InvoiceRow, payments: readonly PaymentRow[]): Invoice {
  const own = payments.filter((p) => p.invoiceId === row.id).sort(comparePayments);
  const paidCents = sumCents(own.map((p) => p.amountCents));
  return {
    id: row.id,
    clientId: row.clientId,
    clientName: row.clientName,
    clientShortName: row.clientShortName,
    externalNumber: row.externalNumber,
    issuedOn: row.issuedOn,
    netCents: row.netCents,
    vatRateBp: row.vatRateBp,
    grossCents: row.grossCents,
    paidCents,
    status: invoiceStatus(paidCents, row.grossCents),
    note: row.note,
    payments: own.map(toPayment),
    createdAt: row.createdAt.toISOString(),
  };
}

/** Invoices with their payments, newest issue date first. One pass over the payments (no per-invoice query). */
export function toInvoiceList(rows: readonly InvoiceRow[], payments: readonly PaymentRow[]): Invoice[] {
  const byInvoice = new Map<string, PaymentRow[]>();
  for (const p of payments) {
    const list = byInvoice.get(p.invoiceId);
    if (list) list.push(p);
    else byInvoice.set(p.invoiceId, [p]);
  }
  return [...rows].sort(compareInvoices).map((row) => toInvoice(row, byInvoice.get(row.id) ?? []));
}

export interface NewInvoiceInput {
  clientId: string;
  externalNumber: string;
  issuedOn: string;
  netCents: number;
  vatRateBp: number;
  note?: string | null | undefined;
}

export interface NewInvoiceValues {
  clientId: string;
  externalNumber: string;
  issuedOn: string;
  netCents: number;
  vatRateBp: number;
  grossCents: number;
  note: string | null;
}

/** The stored values of a recorded invoice: the gross is computed once, with the shared rule (round half up). */
export function buildNewInvoice(input: NewInvoiceInput): NewInvoiceValues {
  const note = input.note === undefined || input.note === null || input.note.trim() === "" ? null : input.note;
  return {
    clientId: input.clientId,
    externalNumber: input.externalNumber,
    issuedOn: input.issuedOn,
    netCents: input.netCents,
    vatRateBp: input.vatRateBp,
    grossCents: grossCents(input.netCents, input.vatRateBp),
    note,
  };
}

/** Field names of a recorded invoice for the audit row (names only: never the number or an amount). */
export function invoiceFields(values: NewInvoiceValues): string[] {
  const fields = ["clientId", "externalNumber", "issuedOn", "netCents", "vatRateBp"];
  if (values.note !== null) fields.push("note");
  return fields;
}

export const PAYMENT_FIELDS = ["receivedOn", "amountCents"] as const;

/** The largest gross a recorded invoice can hold: the `integer` (int4) columns of SPEC §3. */
export const MAX_GROSS_CENTS = 2_147_483_647;

/**
 * Refuses, before any database call, a net whose gross (shared `grossCents`) would not fit the int4 columns: 400
 * `validation.failed` at `netCents` with the zod code of a `.max()` (`too_big`), instead of a 500 from the insert.
 */
export function assertNetFits(netCents: number, vatRateBp: number): void {
  if (grossCents(netCents, vatRateBp) > MAX_GROSS_CENTS) {
    throw problem(400, PROBLEM_CODES.validation, { errors: [{ path: "netCents", code: "too_big" }] });
  }
}

export function duplicateNumber(): AppError {
  return problem(409, PROBLEM_CODES.invoiceDuplicateNumber, {
    errors: [{ path: "externalNumber", code: PROBLEM_CODES.invoiceDuplicateNumber }],
  });
}

/**
 * The payment ceiling (SPEC §5, AC-FIN-5): a payment may close the open balance exactly but never go beyond it, so the
 * paid sum can never exceed the gross amount. Called with the invoice row locked, so two payments posted at once are
 * judged one after the other.
 */
export function assertPaymentFits(grossCentsValue: number, paidCents: number, amountCents: number): void {
  const balance = grossCentsValue - paidCents;
  if (amountCents > balance) {
    throw problem(400, PROBLEM_CODES.paymentExceedsBalance, {
      errors: [{ path: "amountCents", code: PROBLEM_CODES.paymentExceedsBalance }],
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The statement
// ---------------------------------------------------------------------------------------------------------------------

export interface StatementInput {
  /** The current civil month (Athens) of the business clock. */
  month: string;
  billable: readonly BillableGroupRow[];
  nonBillableMinutes: number;
  /** Receipts per month (only months with payments need a row). */
  receipts: ReadonlyArray<{ month: string; cents: number }>;
  outstandingGrossCents: number;
  /** Invoices issued inside the ledger months, with their paid sums. */
  ledgerInvoices: readonly LedgerInvoiceRow[];
}

function emptyMonth(month: string): MonthTime {
  return { month, billableMinutes: 0, billableAmountCents: 0 };
}

export function buildStatement(input: StatementInput): FinanceStatementResponse {
  const months = monthsEndingWith(input.month, LEDGER_MONTHS);
  const inLedger = new Set(months);
  const totals = new Map(months.map((m) => [m, emptyMonth(m)]));

  interface ClientAcc {
    id: string;
    name: string;
    shortName: string | null;
    months: Map<string, MonthTime>;
  }
  const clients = new Map<string, ClientAcc>();
  for (const row of input.billable) {
    if (!inLedger.has(row.month) || row.minutes <= 0 || row.entries <= 0) continue;
    const minutes = row.minutes * row.entries;
    const cents = eventAmountCents(row.minutes, row.rateCents) * row.entries;
    let client = clients.get(row.clientId);
    if (!client) {
      client = {
        id: row.clientId,
        name: row.clientName,
        shortName: row.clientShortName,
        months: new Map(months.map((m) => [m, emptyMonth(m)])),
      };
      clients.set(row.clientId, client);
    }
    const own = client.months.get(row.month) as MonthTime;
    own.billableMinutes += minutes;
    own.billableAmountCents += cents;
    const total = totals.get(row.month) as MonthTime;
    total.billableMinutes += minutes;
    total.billableAmountCents += cents;
  }

  const invoicesByClient = new Map<string, LedgerInvoiceRow[]>();
  for (const inv of input.ledgerInvoices) {
    if (!inLedger.has(monthOfDate(inv.issuedOn))) continue;
    const list = invoicesByClient.get(inv.clientId);
    if (list) list.push(inv);
    else invoicesByClient.set(inv.clientId, [inv]);
  }

  const ledgerClients = sortByNameGreekFirst([...clients.values()]).map((c) => ({
    clientId: c.id,
    clientName: c.name,
    clientShortName: c.shortName,
    months: months.map((m) => c.months.get(m) as MonthTime),
    invoices: [...(invoicesByClient.get(c.id) ?? [])].sort(compareInvoices).map((inv) => ({
      id: inv.id,
      externalNumber: inv.externalNumber,
      issuedOn: inv.issuedOn,
      grossCents: inv.grossCents,
      status: invoiceStatus(inv.paidCents, inv.grossCents),
    })),
  }));

  const receiptMonths = monthsEndingWith(input.month, RECEIPT_MONTHS);
  const receivedBy = new Map<string, number>();
  for (const r of input.receipts) receivedBy.set(r.month, (receivedBy.get(r.month) ?? 0) + r.cents);
  const receipts = receiptMonths.map((m) => ({ month: m, cents: receivedBy.get(m) ?? 0, partial: m === input.month }));

  const current = totals.get(input.month) as MonthTime;
  return {
    month: input.month,
    current: {
      billableMinutes: current.billableMinutes,
      billableAmountCents: current.billableAmountCents,
      nonBillableMinutes: input.nonBillableMinutes,
      receiptsCents: receivedBy.get(input.month) ?? 0,
      outstandingGrossCents: input.outstandingGrossCents,
    },
    ledger: { months, totals: months.map((m) => totals.get(m) as MonthTime), clients: ledgerClients },
    receipts,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Free text
// ---------------------------------------------------------------------------------------------------------------------

/** C0 controls except tab, line feed and carriage return, and DEL: what a multi-line note may not hold (SPEC §5.2). */
const NOTE_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** Why a multi-line text (the invoice note) cannot be stored, or null when it can. */
export function multilineTextFault(text: string): "control-character" | "encoding" | null {
  if (NOTE_CONTROL.test(text)) return "control-character";
  if (LONE_SURROGATE.test(text)) return "encoding";
  return null;
}
