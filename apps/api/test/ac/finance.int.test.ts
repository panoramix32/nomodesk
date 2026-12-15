// Wave 3 acceptance tests of finance (SPEC §3.1, §4.3, §5, §9): the computed statement on the demo data, recorded
// invoices with unique numbers, payments with a derived status and a ceiling, and admin-only deletion. Amounts are integer
// cents; months are Athens civil months of the pinned business clock (14/12/2026).
import { afterEach, describe, expect, it } from "vitest";
import type { FinanceStatementResponse, Invoice } from "@nomodesk/shared";
import type { TestApp } from "../helpers/index.js";
import { count, insertClient, sql } from "../helpers/ac/office.js";
import { body, call, clientIdByShortName, errorPaths, officeWorld, problemOf, seededWorld, TODAY } from "../helpers/ac/wave2.js";
import { insertInvoice, insertPayment } from "../helpers/ac/wave3-office.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("AC-FIN-2: the statement ledger", () => {
  it("AC-FIN-2: October to December 2026 total 70, 695 and 1 190 minutes (7 000, 164 417 and 230 917 cents), ΒΟΡΤΥΠ has 335 minutes and 67 167 cents in December, and clients without billable time are omitted", async () => {
    const w = await seededWorld();
    app = w.app;
    const res = await call(w.app, "np", "GET", "/finance/statement");
    expect(res.statusCode).toBe(200);
    const statement = body<FinanceStatementResponse>(res);

    expect(statement.ledger.months).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(statement.ledger.totals).toEqual([
      { month: "2026-10", billableMinutes: 70, billableAmountCents: 7000 },
      { month: "2026-11", billableMinutes: 695, billableAmountCents: 164_417 },
      { month: "2026-12", billableMinutes: 1190, billableAmountCents: 230_917 },
    ]);

    const vortyp = statement.ledger.clients.find((c) => c.clientShortName === "ΒΟΡΤΥΠ");
    expect(vortyp, "ΒΟΡΤΥΠ is in the ledger").toBeDefined();
    expect(vortyp?.clientId).toBe(await clientIdByShortName("ΒΟΡΤΥΠ"));
    expect(vortyp?.months.find((m) => m.month === "2026-12")).toEqual({ month: "2026-12", billableMinutes: 335, billableAmountCents: 67_167 });

    const withTime = await sql<{ id: string }>(
      `select distinct m.client_id as id from events e join matters m on m.id = e.matter_id
        where e.billable and e.minutes > 0 and e.occurred_on between '2026-10-01' and '2026-12-31'`,
    );
    const total = await count("clients");
    expect(withTime.length, "some seeded clients have no billable time in the three months").toBeLessThan(total);
    expect(statement.ledger.clients.map((c) => c.clientId).sort()).toEqual(withTime.map((r) => r.id).sort());
    for (const client of statement.ledger.clients) {
      expect(client.months.reduce((sum, m) => sum + m.billableMinutes, 0), `${client.clientShortName ?? client.clientName} has billable minutes`).toBeGreaterThan(0);
    }
  });
});

describe("AC-FIN-6: receipts per month", () => {
  it("AC-FIN-6: receipts for July to December 2026 are 979 600, 421 600, 1 134 600, 1 357 800, 508 400 and 584 400 cents and December is flagged as the current, partial month", async () => {
    const w = await seededWorld();
    app = w.app;
    const res = await call(w.app, "np", "GET", "/finance/statement");
    expect(res.statusCode).toBe(200);
    const statement = body<FinanceStatementResponse>(res);
    expect(statement.receipts).toEqual([
      { month: "2026-07", cents: 979_600, partial: false },
      { month: "2026-08", cents: 421_600, partial: false },
      { month: "2026-09", cents: 1_134_600, partial: false },
      { month: "2026-10", cents: 1_357_800, partial: false },
      { month: "2026-11", cents: 508_400, partial: false },
      { month: "2026-12", cents: 584_400, partial: true },
    ]);
    expect(statement.month).toBe("2026-12");
  });
});

describe("AC-FIN-4: invoice numbers are unique", () => {
  it("AC-FIN-4: posting a second invoice numbered Α-0401 answers 409 invoice.duplicate-number and names the number field", async () => {
    const w = await seededWorld();
    app = w.app;
    const existing = await sql<{ id: string; client_id: string }>(`select id, client_id from invoices where external_number = 'Α-0401'`);
    expect(existing, "the seed records the invoice Α-0401").toHaveLength(1);
    const before = await count("invoices");

    const res = await call(w.app, "np", "POST", "/invoices", {
      clientId: existing[0]?.client_id,
      externalNumber: "Α-0401",
      issuedOn: TODAY,
      netCents: 100_000,
    });
    expect(res.statusCode).toBe(409);
    expect(problemOf(res).code).toBe("invoice.duplicate-number");
    expect(errorPaths(res)).toContain("externalNumber");
    expect(await count("invoices"), "nothing was recorded").toBe(before);
  });
});

describe("AC-FIN-5: payments and the derived status", () => {
  const cases = [
    { name: "50 000 on top of nothing received", received: 0, payment: 50_000, expected: { status: "partial", paidCents: 50_000 } },
    { name: "74 000 on top of 50 000 received", received: 50_000, payment: 74_000, expected: { status: "paid", paidCents: 124_000 } },
    { name: "1 cent on top of 124 000 received", received: 124_000, payment: 1, expected: null },
  ] as const;

  it("AC-FIN-5: on an invoice of 124 000 gross, 50 000 makes it partial, 74 000 more make it paid, and 1 cent beyond the balance answers 400 payment.exceeds-balance", async () => {
    const w = await officeWorld();
    app = w.app;
    const clientId = await insertClient(w.office.practiceId, w.mt.id, { name: "Πελάτης πληρωμών ΑΕ", shortName: "ΠΛΗΡΩΜΕΣ" });
    for (const [i, c] of cases.entries()) {
      const invoiceId = await insertInvoice(w.office.practiceId, {
        clientId, createdBy: w.mt.id, number: `Τ-90${i}`, issuedOn: "2026-12-10", netCents: 100_000,
      });
      if (c.received > 0) {
        await insertPayment(w.office.practiceId, { invoiceId, createdBy: w.mt.id, receivedOn: "2026-12-11", amountCents: c.received });
      }
      const res = await call(w.app, "np", "POST", `/invoices/${invoiceId}/payments`, { receivedOn: TODAY, amountCents: c.payment });
      if (c.expected) {
        expect(res.statusCode, c.name).toBe(200);
        const invoice = body<Invoice>(res);
        expect(invoice.grossCents, c.name).toBe(124_000);
        expect(invoice.status, c.name).toBe(c.expected.status);
        expect(invoice.paidCents, c.name).toBe(c.expected.paidCents);
      } else {
        expect(res.statusCode, c.name).toBe(400);
        expect(problemOf(res).code, c.name).toBe("payment.exceeds-balance");
        expect(await count("payments", "invoice_id = $1", [invoiceId]), "no payment was added").toBe(1);
      }
    }
  });
});

describe("AC-FIN-9: only an admin deletes payments and invoices", () => {
  it("AC-FIN-9: NP's deletion of a payment and then of its invoice answers 403 and deletes nothing; MT's answers 204 and both are gone", async () => {
    const w = await officeWorld();
    app = w.app;
    const clientId = await insertClient(w.office.practiceId, w.mt.id, { name: "Πελάτης διαγραφών ΑΕ", shortName: "ΔΙΑΓΡΑΦΕΣ" });
    const invoiceId = await insertInvoice(w.office.practiceId, { clientId, createdBy: w.mt.id, number: "Τ-901", issuedOn: "2026-12-10", netCents: 100_000 });
    const paymentId = await insertPayment(w.office.practiceId, { invoiceId, createdBy: w.mt.id, receivedOn: "2026-12-11", amountCents: 50_000 });

    const npPayment = await call(w.app, "np", "DELETE", `/payments/${paymentId}`);
    const npInvoice = await call(w.app, "np", "DELETE", `/invoices/${invoiceId}`);
    expect(npPayment.statusCode).toBe(403);
    expect(npInvoice.statusCode).toBe(403);
    expect(await count("payments", "id = $1", [paymentId]), "NP deleted nothing: the payment").toBe(1);
    expect(await count("invoices", "id = $1", [invoiceId]), "NP deleted nothing: the invoice").toBe(1);

    const mtPayment = await call(w.app, "mt", "DELETE", `/payments/${paymentId}`);
    expect(mtPayment.statusCode).toBe(204);
    expect(await count("payments", "id = $1", [paymentId])).toBe(0);
    const mtInvoice = await call(w.app, "mt", "DELETE", `/invoices/${invoiceId}`);
    expect(mtInvoice.statusCode).toBe(204);
    expect(await count("invoices", "id = $1", [invoiceId])).toBe(0);
  });
});
