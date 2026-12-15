import { FinanceStatementResponse, InvoiceSchema } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { AppError } from "../../lib/problem.js";
import {
  assertNetFits,
  assertPaymentFits,
  MAX_GROSS_CENTS,
  buildNewInvoice,
  buildStatement,
  dateRangeOf,
  invoiceFields,
  lastDayOf,
  monthOfDate,
  monthsEndingWith,
  multilineTextFault,
  shiftMonth,
  toInvoice,
  toInvoiceList,
  type BillableGroupRow,
  type InvoiceRow,
  type PaymentRow,
} from "./service.js";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function invoiceRow(n: number, overrides: Partial<InvoiceRow> = {}): InvoiceRow {
  return {
    id: uuid(n), practiceId: uuid(1), clientId: uuid(800), clientName: "Πελάτης ΑΕ", clientShortName: "ΠΕΛ",
    externalNumber: `Τ-${n}`, issuedOn: "2026-12-10", netCents: 100_000, vatRateBp: 2400, grossCents: 124_000, note: null,
    createdBy: uuid(700), createdAt: new Date("2026-12-10T08:00:00Z"), ...overrides,
  };
}

function paymentRow(n: number, invoiceId: string, amountCents: number, receivedOn = "2026-12-11", createdAt = "2026-12-11T08:00:00Z"): PaymentRow {
  return { id: uuid(n), practiceId: uuid(1), invoiceId, receivedOn, amountCents, createdBy: uuid(700), createdAt: new Date(createdAt) };
}

function group(clientN: number, name: string, month: string, minutes: number, rateCents: number, entries = 1): BillableGroupRow {
  return { clientId: uuid(clientN), clientName: name, clientShortName: null, month, minutes, rateCents, entries };
}

function codeOf(fn: () => void): string | null {
  try {
    fn();
    return null;
  } catch (error) {
    return error instanceof AppError ? `${error.status} ${error.code}` : "other";
  }
}

describe("finance months", () => {
  it("moves months across year boundaries and lists the months that end with the current one, oldest first", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(monthsEndingWith("2026-12", 3)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(monthsEndingWith("2027-02", 6)).toEqual(["2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"]);
  });

  it("knows the last day of each month, leap years included, and the month of a civil date", () => {
    expect(lastDayOf("2026-02")).toBe("2026-02-28");
    expect(lastDayOf("2028-02")).toBe("2028-02-29");
    expect(lastDayOf("2026-12")).toBe("2026-12-31");
    expect(dateRangeOf("2026-10", "2026-12")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(monthOfDate("2027-01-01")).toBe("2027-01");
  });

  it("refuses a malformed month", () => {
    expect(() => shiftMonth("2026-13", 1)).toThrow(RangeError);
  });
});

describe("the statement", () => {
  it("prices every entry on its own and sums the rounded amounts (never a rounded sum of raw values)", () => {
    // 1 minute at 100 cents an hour is 1.67 cents, rounded to 2 per entry: three entries are 6 cents, not round(5.0) = 5.
    const statement = buildStatement({
      month: "2026-12",
      billable: [group(800, "Άλφα ΑΕ", "2026-12", 1, 100, 3)],
      nonBillableMinutes: 0,
      receipts: [],
      outstandingGrossCents: 0,
      ledgerInvoices: [],
    });
    expect(statement.current.billableMinutes).toBe(3);
    expect(statement.current.billableAmountCents).toBe(6);
    expect(statement.ledger.totals.at(-1)).toEqual({ month: "2026-12", billableMinutes: 3, billableAmountCents: 6 });
  });

  it("fills every ledger month for each client, totals per month and orders clients Greek first", () => {
    const statement = buildStatement({
      month: "2026-12",
      billable: [
        group(801, "Nordwind GmbH", "2026-11", 60, 18_000),
        group(802, "Βόρτυπ ΑΕ", "2026-12", 90, 12_000, 2),
        group(802, "Βόρτυπ ΑΕ", "2026-10", 30, 12_000),
        group(803, "Παλιός πελάτης", "2026-09", 600, 12_000),
      ],
      nonBillableMinutes: 45,
      receipts: [],
      outstandingGrossCents: 0,
      ledgerInvoices: [],
    });
    expect(statement.ledger.months).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(statement.ledger.clients.map((c) => c.clientName)).toEqual(["Βόρτυπ ΑΕ", "Nordwind GmbH"]);
    expect(statement.ledger.clients[0]?.months).toEqual([
      { month: "2026-10", billableMinutes: 30, billableAmountCents: 6000 },
      { month: "2026-11", billableMinutes: 0, billableAmountCents: 0 },
      { month: "2026-12", billableMinutes: 180, billableAmountCents: 36_000 },
    ]);
    expect(statement.ledger.totals).toEqual([
      { month: "2026-10", billableMinutes: 30, billableAmountCents: 6000 },
      { month: "2026-11", billableMinutes: 60, billableAmountCents: 18_000 },
      { month: "2026-12", billableMinutes: 180, billableAmountCents: 36_000 },
    ]);
    expect(statement.current.nonBillableMinutes).toBe(45);
    expect(FinanceStatementResponse.safeParse(statement).success).toBe(true);
  });

  it("lists six receipt months with zeros, flags only the current one as partial, and attaches ledger-month invoices", () => {
    const statement = buildStatement({
      month: "2027-01",
      billable: [group(800, "Άλφα ΑΕ", "2027-01", 60, 6000)],
      nonBillableMinutes: 0,
      receipts: [{ month: "2026-12", cents: 124_000 }, { month: "2027-01", cents: 1 }, { month: "2026-01", cents: 99 }],
      outstandingGrossCents: 123_999,
      ledgerInvoices: [
        { id: uuid(1), clientId: uuid(800), externalNumber: "Α-1", issuedOn: "2026-11-30", grossCents: 124_000, paidCents: 124_000 },
        { id: uuid(2), clientId: uuid(800), externalNumber: "Α-2", issuedOn: "2027-01-02", grossCents: 124_000, paidCents: 1 },
        { id: uuid(3), clientId: uuid(800), externalNumber: "Α-0", issuedOn: "2026-10-31", grossCents: 124_000, paidCents: 0 },
        { id: uuid(4), clientId: uuid(999), externalNumber: "Α-3", issuedOn: "2027-01-02", grossCents: 124_000, paidCents: 0 },
      ],
    });
    expect(statement.receipts).toEqual([
      { month: "2026-08", cents: 0, partial: false },
      { month: "2026-09", cents: 0, partial: false },
      { month: "2026-10", cents: 0, partial: false },
      { month: "2026-11", cents: 0, partial: false },
      { month: "2026-12", cents: 124_000, partial: false },
      { month: "2027-01", cents: 1, partial: true },
    ]);
    expect(statement.current.receiptsCents).toBe(1);
    expect(statement.current.outstandingGrossCents).toBe(123_999);
    expect(statement.ledger.clients[0]?.invoices.map((i) => [i.externalNumber, i.status])).toEqual([
      ["Α-2", "partial"],
      ["Α-1", "paid"],
    ]);
  });
});

describe("recorded invoices and payments", () => {
  it("computes the gross once with the shared rule and stores a blank note as null", () => {
    const values = buildNewInvoice({ clientId: uuid(800), externalNumber: "Α-1", issuedOn: "2026-12-14", netCents: 100_001, vatRateBp: 2400, note: "  " });
    expect(values.grossCents).toBe(124_001);
    expect(values.note).toBeNull();
    expect(invoiceFields(values)).toEqual(["clientId", "externalNumber", "issuedOn", "netCents", "vatRateBp"]);
    expect(invoiceFields({ ...values, note: "σημείωση" })).toContain("note");
  });

  it("derives paid and status from the invoice's own payments, in the order received", () => {
    const row = invoiceRow(1);
    const payments = [
      paymentRow(12, row.id, 74_000, "2026-12-12"),
      paymentRow(11, row.id, 50_000, "2026-12-11"),
      paymentRow(13, uuid(2), 5, "2026-12-11"),
    ];
    const invoice = toInvoice(row, payments);
    expect(invoice.paidCents).toBe(124_000);
    expect(invoice.status).toBe("paid");
    expect(invoice.payments.map((p) => p.id)).toEqual([uuid(11), uuid(12)]);
    expect(InvoiceSchema.safeParse(invoice).success).toBe(true);
    expect(toInvoice(row, [paymentRow(14, row.id, 1)]).status).toBe("partial");
    expect(toInvoice(row, []).status).toBe("unpaid");
  });

  it("lists invoices newest issue date first, then the higher number, each with its payments", () => {
    const rows = [
      invoiceRow(1, { issuedOn: "2026-11-30", externalNumber: "Α-0398" }),
      invoiceRow(2, { issuedOn: "2026-12-10", externalNumber: "Α-0407" }),
      invoiceRow(3, { issuedOn: "2026-11-30", externalNumber: "Α-0401" }),
    ];
    const list = toInvoiceList(rows, [paymentRow(11, uuid(1), 384_400)]);
    expect(list.map((i) => i.externalNumber)).toEqual(["Α-0407", "Α-0401", "Α-0398"]);
    expect(list.map((i) => i.paidCents)).toEqual([0, 0, 384_400]);
  });

  it("lets a payment close the balance exactly and refuses one cent beyond it", () => {
    expect(codeOf(() => assertPaymentFits(124_000, 50_000, 74_000))).toBeNull();
    expect(codeOf(() => assertPaymentFits(124_000, 124_000, 1))).toBe("400 payment.exceeds-balance");
    expect(codeOf(() => assertPaymentFits(124_000, 0, 124_001))).toBe("400 payment.exceeds-balance");
  });

  it("accepts a net whose gross is exactly the int4 maximum and refuses one cent more at netCents", () => {
    // 1 731 841 651 net at 24 % is 2 147 483 647 gross; one more cent of net is 2 147 483 648.
    expect(codeOf(() => assertNetFits(1_731_841_651, 2400))).toBeNull();
    expect(codeOf(() => assertNetFits(1_731_841_652, 2400))).toBe("400 validation.failed");
    expect(codeOf(() => assertNetFits(MAX_GROSS_CENTS, 0))).toBeNull();
    expect(codeOf(() => assertNetFits(MAX_GROSS_CENTS + 1, 0))).toBe("400 validation.failed");
    try {
      assertNetFits(1_731_841_652, 2400);
    } catch (error) {
      expect((error as AppError).extra.errors).toEqual([{ path: "netCents", code: "too_big" }]);
    }
  });

  it("accepts tabs and line breaks in a note but not other control characters or a lone surrogate", () => {
    expect(multilineTextFault("γραμμή 1\nγραμμή 2\r\n\tεσοχή")).toBeNull();
    expect(multilineTextFault("a\u0000b")).toBe("control-character");
    expect(multilineTextFault("a\u007fb")).toBe("control-character");
    expect(multilineTextFault("a\ud800b")).toBe("encoding");
  });
});
