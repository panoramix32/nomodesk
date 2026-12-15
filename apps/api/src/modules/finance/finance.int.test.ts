// Integration tests of the finance module on the worker schema: practice scoping, the payment ceiling under concurrent
// requests, a payment racing an invoice delete, deleting an invoice with payments, audit rows in the write transaction,
// text rules, the statement's month boundaries and per-entry rounding, and the client export/deletion helpers.
// Self-contained (src/ cannot import test/): its own pool on DATABASE_URL.
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FinanceStatementResponse, Invoice, InvoiceListResponse } from "@nomodesk/shared";
import { buildApp } from "../../app.js";
import { withTransaction } from "../../db/client.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import type { AuthContext } from "../../lib/types.js";
import { inReadSnapshot, readStatementInputs } from "./reads.js";
import { financeRepo } from "./repo.js";
import { buildStatement } from "./service.js";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
afterAll(async () => {
  await pool.end();
});

async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const { rows } = await pool.query(text, params);
  return rows as T[];
}
async function one(text: string, params: unknown[] = []): Promise<string> {
  return ((await q<{ id: string }>(text, params))[0] as { id: string }).id;
}
async function countOf(table: string, where = "true", params: unknown[] = []): Promise<number> {
  return Number((await q<{ n: string }>(`select count(*)::int as n from ${table} where ${where}`, params))[0]?.n ?? 0);
}

class Recorder implements AuditRecorder {
  entries: AuditEntry[] = [];
  failing = false;
  async record(_db: unknown, entry: AuditEntry): Promise<void> {
    if (this.failing) throw new Error("audit down");
    this.entries.push(structuredClone(entry));
  }
}

const HEADER = "x-test-person";

interface World {
  practiceId: string;
  otherPracticeId: string;
  mt: string;
  np: string;
  otherMt: string;
  client: string;
  otherClient: string;
  matter: string;
  archived: string;
  otherMatter: string;
}

async function person(practiceId: string, name: string, initials: string, rate: number, admin = false) {
  return one(
    `insert into people (practice_id, kind, full_name, initials, email, default_rate_cents, is_admin)
     values ($1, 'user', $2, $3, $4, $5, $6) returning id`,
    [practiceId, name, initials, `${initials.toLowerCase()}-${practiceId.slice(0, 8)}@office.example.test`, rate, admin],
  );
}
async function clientRow(practiceId: string, name: string, by: string) {
  return one(
    `insert into clients (practice_id, name, type, name_search, created_by) values ($1, $2, 'legal', $3, $4) returning id`,
    [practiceId, name, name.toLowerCase(), by],
  );
}
async function matterRow(practiceId: string, client: string, category: string, lead: string, code: string, status = "active") {
  const [, year, seq] = /(\d{4})\/(\d+)$/.exec(code) as RegExpExecArray;
  return one(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, closed_on, created_by)
     values ($1, $2, $3, $4, $5, $6, 'Φάκελος', 'φακελος', $7, $8, '2026-01-01', $9, $8) returning id`,
    [practiceId, client, code, Number(year), Number(seq), category, status, lead, status === "archived" ? "2026-12-01" : null],
  );
}
async function eventRow(practiceId: string, matterId: string, author: string, on: string, minutes: number, rate: number, billable = true) {
  return one(
    `insert into events (practice_id, matter_id, occurred_on, minutes, kind, note, author_person_id, billable, rate_cents, created_by)
     values ($1, $2, $3, $4, 'note', 'κείμενο', $5, $6, $7, $5) returning id`,
    [practiceId, matterId, on, minutes, author, billable, rate],
  );
}
async function invoiceRow(practiceId: string, client: string, by: string, number: string, issuedOn: string, net: number) {
  return one(
    `insert into invoices (practice_id, client_id, external_number, issued_on, net_cents, vat_rate_bp, gross_cents, created_by)
     values ($1, $2, $3, $4, $5, 2400, $6, $7) returning id`,
    [practiceId, client, number, issuedOn, net, Math.floor((net * 12_400 + 5000) / 10_000), by],
  );
}
async function paymentRow(practiceId: string, invoice: string, by: string, on: string, amount: number) {
  return one(
    `insert into payments (practice_id, invoice_id, received_on, amount_cents, created_by) values ($1, $2, $3, $4, $5) returning id`,
    [practiceId, invoice, on, amount, by],
  );
}

async function buildWorld(): Promise<World> {
  await q(`truncate table practices restart identity cascade`);
  const practiceId = await one(`insert into practices (name) values ('Γραφείο Α') returning id`);
  const otherPracticeId = await one(`insert into practices (name) values ('Γραφείο Β') returning id`);
  const mt = await person(practiceId, "Μαρία Θεοδωρίδου", "ΜΘ", 15000, true);
  const np = await person(practiceId, "Νίκος Παπαδάκης", "ΝΠ", 11000);
  const otherMt = await person(otherPracticeId, "Ξένη Διαχειρίστρια", "ΞΔ", 9000, true);
  const category = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [practiceId]);
  const otherCategory = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [otherPracticeId]);
  const client = await clientRow(practiceId, "Πελάτης ΑΕ", mt);
  const otherClient = await clientRow(otherPracticeId, "Ξένος ΑΕ", otherMt);
  const matter = await matterRow(practiceId, client, category, mt, "Φ-2026/001");
  const archived = await matterRow(practiceId, client, category, mt, "Φ-2025/010", "archived");
  const otherMatter = await matterRow(otherPracticeId, otherClient, otherCategory, otherMt, "Φ-2026/001");
  return { practiceId, otherPracticeId, mt, np, otherMt, client, otherClient, matter, archived, otherMatter };
}

let app: FastifyInstance | null = null;
let audit: Recorder;
let world: World;

async function start(): Promise<FastifyInstance> {
  audit = new Recorder();
  const people: Record<string, AuthContext> = {
    mt: { personId: world.mt, practiceId: world.practiceId, isAdmin: true, authUserId: "auth-mt" },
    np: { personId: world.np, practiceId: world.practiceId, isAdmin: false, authUserId: "auth-np" },
    other: { personId: world.otherMt, practiceId: world.otherPracticeId, isAdmin: true, authUserId: "auth-other" },
  };
  app = await buildApp({
    audit,
    config: { LOG_LEVEL: "silent" },
    sessionResolver: async (request: FastifyRequest) => {
      const name = request.headers[HEADER];
      return typeof name === "string" ? (people[name] ?? null) : null;
    },
  });
  return app;
}

const as = (name: string) => ({ [HEADER]: name });
const req = (a: FastifyInstance, who: string, method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
  a.inject({ method, url, headers: as(who), ...(payload ? { payload } : {}) });
const json = <T>(res: { body: string }): T => JSON.parse(res.body) as T;

beforeEach(async () => {
  world = await buildWorld();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("practice scoping", () => {
  it("answers 404 for another practice's client, invoice and payment, and lists nothing of theirs", async () => {
    const a = await start();
    const theirs = await invoiceRow(world.otherPracticeId, world.otherClient, world.otherMt, "Ξ-1", "2026-12-01", 100_000);
    const theirPayment = await paymentRow(world.otherPracticeId, theirs, world.otherMt, "2026-12-02", 1000);
    const mine = await invoiceRow(world.practiceId, world.client, world.mt, "Α-1", "2026-12-01", 100_000);

    const record = await req(a, "np", "POST", "/invoices", { clientId: world.otherClient, externalNumber: "Α-2", issuedOn: "2026-12-14", netCents: 100 });
    expect(record.statusCode).toBe(404);
    expect((await req(a, "np", "POST", `/invoices/${theirs}/payments`, { receivedOn: "2026-12-14", amountCents: 1 })).statusCode).toBe(404);
    expect((await req(a, "mt", "DELETE", `/payments/${theirPayment}`)).statusCode).toBe(404);
    expect((await req(a, "mt", "DELETE", `/invoices/${theirs}`)).statusCode).toBe(404);
    expect(await countOf("invoices", "id = $1", [theirs])).toBe(1);
    expect(await countOf("payments", "id = $1", [theirPayment])).toBe(1);
    expect(await countOf("invoices", "practice_id = $1", [world.practiceId])).toBe(1);

    const list = json<InvoiceListResponse>(await req(a, "np", "GET", "/invoices"));
    expect(list.invoices.map((i) => i.id)).toEqual([mine]);
    const filtered = await req(a, "np", "GET", `/invoices?clientId=${world.otherClient}`);
    expect(json<InvoiceListResponse>(filtered).invoices).toEqual([]);

    const statement = json<FinanceStatementResponse>(await req(a, "np", "GET", "/finance/statement"));
    expect(statement.receipts.reduce((n, r) => n + r.cents, 0)).toBe(0);
    expect(statement.current.outstandingGrossCents).toBe(124_000);
  });

  it("lets NP record but not delete, and checks the admin level before looking anything up", async () => {
    const a = await start();
    const created = await req(a, "np", "POST", "/invoices", { clientId: world.client, externalNumber: "Α-10", issuedOn: "2026-12-14", netCents: 100_000 });
    expect(created.statusCode).toBe(201);
    const invoice = json<Invoice>(created);
    expect(invoice).toMatchObject({ grossCents: 124_000, paidCents: 0, status: "unpaid", payments: [], vatRateBp: 2400, clientName: "Πελάτης ΑΕ" });
    expect((await req(a, "np", "DELETE", `/invoices/${invoice.id}`)).statusCode).toBe(403);
    expect((await req(a, "np", "DELETE", "/invoices/00000000-0000-4000-8000-000000000009")).statusCode).toBe(403);
    expect(await countOf("invoices", "id = $1", [invoice.id])).toBe(1);
  });
});

describe("payments", () => {
  it("accepts at most the gross amount when payments are posted at the same moment", async () => {
    const a = await start();
    const invoice = await invoiceRow(world.practiceId, world.client, world.mt, "Α-1", "2026-12-01", 100_000);
    const answers = await Promise.all(
      Array.from({ length: 5 }, () => req(a, "np", "POST", `/invoices/${invoice}/payments`, { receivedOn: "2026-12-14", amountCents: 30_000 })),
    );
    const codes = answers.map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 200, 200, 200, 400]);
    const paid = await q<{ s: number }>(`select coalesce(sum(amount_cents), 0)::int as s from payments where invoice_id = $1`, [invoice]);
    expect(paid[0]?.s).toBe(120_000);
    expect(audit.entries.filter((e) => e.entityType === "payment")).toHaveLength(4);
  });

  it("never lets two payments that each fit together exceed the gross", async () => {
    const a = await start();
    const invoice = await invoiceRow(world.practiceId, world.client, world.mt, "Α-1", "2026-12-01", 100_000);
    const [x, y] = await Promise.all([
      req(a, "np", "POST", `/invoices/${invoice}/payments`, { receivedOn: "2026-12-14", amountCents: 74_000 }),
      req(a, "mt", "POST", `/invoices/${invoice}/payments`, { receivedOn: "2026-12-14", amountCents: 74_000 }),
    ]);
    expect([x?.statusCode, y?.statusCode].sort()).toEqual([200, 400]);
    expect(await countOf("payments", "invoice_id = $1", [invoice])).toBe(1);
  });

  it("refuses any payment on an invoice paid in full and names the amount field", async () => {
    const a = await start();
    const invoice = await invoiceRow(world.practiceId, world.client, world.mt, "Α-1", "2026-12-01", 100_000);
    await paymentRow(world.practiceId, invoice, world.mt, "2026-12-02", 124_000);
    const res = await req(a, "np", "POST", `/invoices/${invoice}/payments`, { receivedOn: "2026-12-14", amountCents: 1 });
    expect(res.statusCode).toBe(400);
    expect(json<{ code: string; errors: Array<{ path: string }> }>(res)).toMatchObject({ code: "payment.exceeds-balance", errors: [{ path: "amountCents" }] });
    expect(audit.entries).toEqual([]);
  });

  it("serialises a payment and the deletion of its invoice: no orphan, no server error", async () => {
    const a = await start();
    for (let round = 0; round < 3; round++) {
      const invoice = await invoiceRow(world.practiceId, world.client, world.mt, `Α-${round}`, "2026-12-01", 100_000);
      const [pay, del] = await Promise.all([
        req(a, "np", "POST", `/invoices/${invoice}/payments`, { receivedOn: "2026-12-14", amountCents: 1000 }),
        req(a, "mt", "DELETE", `/invoices/${invoice}`),
      ]);
      expect(del?.statusCode).toBe(204);
      expect([200, 404]).toContain(pay?.statusCode);
      expect(await countOf("invoices", "id = $1", [invoice])).toBe(0);
      expect(await countOf("payments", "invoice_id = $1", [invoice])).toBe(0);
    }
  });
});

describe("deleting", () => {
  it("deletes an invoice together with its payments in one audited request", async () => {
    const a = await start();
    const invoice = await invoiceRow(world.practiceId, world.client, world.mt, "Α-1", "2026-12-01", 100_000);
    await paymentRow(world.practiceId, invoice, world.mt, "2026-12-02", 1000);
    await paymentRow(world.practiceId, invoice, world.mt, "2026-12-03", 2000);
    const res = await req(a, "mt", "DELETE", `/invoices/${invoice}`);
    expect(res.statusCode).toBe(204);
    expect(await countOf("payments", "invoice_id = $1", [invoice])).toBe(0);
    expect(audit.entries).toEqual([
      expect.objectContaining({ action: "delete", entityType: "invoice", entityId: invoice, clientId: world.client, meta: { paymentCount: 2 } }),
    ]);
    expect((await req(a, "mt", "DELETE", `/invoices/${invoice}`)).statusCode).toBe(404);
  });

  it("answers 404 for a payment that is already gone", async () => {
    const a = await start();
    const invoice = await invoiceRow(world.practiceId, world.client, world.mt, "Α-1", "2026-12-01", 100_000);
    const payment = await paymentRow(world.practiceId, invoice, world.mt, "2026-12-02", 1000);
    expect((await req(a, "mt", "DELETE", `/payments/${payment}`)).statusCode).toBe(204);
    expect((await req(a, "mt", "DELETE", `/payments/${payment}`)).statusCode).toBe(404);
    expect(audit.entries).toHaveLength(1);
  });
});

describe("audit and text rules", () => {
  it("rolls the invoice back and answers 500 when the audit row cannot be written", async () => {
    const a = await start();
    audit.failing = true;
    const res = await req(a, "np", "POST", "/invoices", { clientId: world.client, externalNumber: "Α-1", issuedOn: "2026-12-14", netCents: 100 });
    expect(res.statusCode).toBe(500);
    expect(await countOf("invoices")).toBe(0);
    const invoice = await invoiceRow(world.practiceId, world.client, world.mt, "Α-2", "2026-12-01", 100_000);
    const pay = await req(a, "np", "POST", `/invoices/${invoice}/payments`, { receivedOn: "2026-12-14", amountCents: 1 });
    expect(pay.statusCode).toBe(500);
    expect(await countOf("payments")).toBe(0);
  });

  it("refuses control characters in the number and in the note with their path and code, before anything is stored", async () => {
    const a = await start();
    const base = { clientId: world.client, issuedOn: "2026-12-14", netCents: 100 };
    const errorsOf = (res: { body: string }) => json<{ code: string; errors: Array<{ path: string; code: string }> }>(res);
    const tab = await req(a, "np", "POST", "/invoices", { ...base, externalNumber: "Α\t1" });
    expect(tab.statusCode).toBe(400);
    expect(errorsOf(tab)).toMatchObject({ code: "validation.failed", errors: [{ path: "externalNumber", code: "control-character" }] });
    const nulNumber = await req(a, "np", "POST", "/invoices", { ...base, externalNumber: "Α\u00001" });
    expect(nulNumber.statusCode).toBe(400);
    expect(errorsOf(nulNumber)).toMatchObject({ errors: [{ path: "externalNumber", code: "control-character" }] });
    const nulNote = await req(a, "np", "POST", "/invoices", { ...base, externalNumber: "Α-1", note: "a\u0000b" });
    expect(nulNote.statusCode).toBe(400);
    expect(errorsOf(nulNote)).toMatchObject({ errors: [{ path: "note", code: "control-character" }] });
    const lone = await req(a, "np", "POST", "/invoices", { ...base, externalNumber: "Α-1", note: "a\ud800b" });
    expect(lone.statusCode).toBe(400);
    expect(errorsOf(lone)).toMatchObject({ errors: [{ path: "note", code: "encoding" }] });
    expect(await countOf("invoices")).toBe(0);
    expect(audit.entries).toEqual([]);
  });

  it("stores a two-line note unchanged", async () => {
    const a = await start();
    const base = { clientId: world.client, issuedOn: "2026-12-14", netCents: 100 };
    const multi = await req(a, "np", "POST", "/invoices", { ...base, externalNumber: "Α-1", note: "γραμμή 1\nγραμμή 2" });
    expect(multi.statusCode).toBe(201);
    expect(json<Invoice>(multi).note).toBe("γραμμή 1\nγραμμή 2");
    expect((await q<{ note: string }>(`select note from invoices where external_number = 'Α-1'`))[0]?.note).toBe("γραμμή 1\nγραμμή 2");
    expect(audit.entries.at(-1)?.meta).toEqual({ fields: ["clientId", "externalNumber", "issuedOn", "netCents", "vatRateBp", "note"] });
  });
});

describe("the statement", () => {
  it("counts an entry of the 1st in the new month, prices each entry on its own, and dates receipts by received_on", async () => {
    const a = await start();
    // 1 minute at 100 cents an hour rounds to 2 cents per entry: three entries are 6 cents, not a rounded 5.
    for (let i = 0; i < 3; i++) await eventRow(world.practiceId, world.matter, world.np, "2026-12-01", 1, 100);
    await eventRow(world.practiceId, world.matter, world.np, "2026-11-30", 60, 12_000);
    await eventRow(world.practiceId, world.archived, world.np, "2026-10-01", 30, 12_000);
    await eventRow(world.practiceId, world.matter, world.np, "2026-09-30", 600, 12_000);
    await eventRow(world.practiceId, world.matter, world.np, "2026-12-14", 45, 12_000, false);
    await eventRow(world.otherPracticeId, world.otherMatter, world.otherMt, "2026-12-02", 600, 9000);
    const invoice = await invoiceRow(world.practiceId, world.client, world.mt, "Α-1", "2026-11-30", 1_000_000);
    await paymentRow(world.practiceId, invoice, world.mt, "2026-07-01", 100);
    await paymentRow(world.practiceId, invoice, world.mt, "2026-06-30", 10_000);
    await paymentRow(world.practiceId, invoice, world.mt, "2026-12-31", 7);

    const res = await req(a, "np", "GET", "/finance/statement");
    expect(res.statusCode).toBe(200);
    const s = json<FinanceStatementResponse>(res);
    expect(s.month).toBe("2026-12");
    expect(s.ledger.totals).toEqual([
      { month: "2026-10", billableMinutes: 30, billableAmountCents: 6000 },
      { month: "2026-11", billableMinutes: 60, billableAmountCents: 12_000 },
      { month: "2026-12", billableMinutes: 3, billableAmountCents: 6 },
    ]);
    expect(s.current).toEqual({
      billableMinutes: 3,
      billableAmountCents: 6,
      nonBillableMinutes: 45,
      receiptsCents: 7,
      outstandingGrossCents: 1_240_000 - 10_107,
    });
    expect(s.receipts.map((r) => r.cents)).toEqual([100, 0, 0, 0, 0, 7]);
    expect(s.ledger.clients.map((c) => c.clientId)).toEqual([world.client]);
    expect(s.ledger.clients[0]?.invoices).toEqual([expect.objectContaining({ id: invoice, status: "partial" })]);
    expect(audit.entries).toEqual([expect.objectContaining({ action: "view", entityType: "finance", meta: { clientCount: 1, invoiceCount: 1 } })]);
  });
});

describe("the statement snapshot", () => {
  it("shows a payment that commits between its reads in neither receipts nor outstanding, and in both on the next request", async () => {
    const a = await start();
    const invoice = await invoiceRow(world.practiceId, world.client, world.mt, "Α-1", "2026-12-01", 100_000);
    let committed = "";
    const inputs = await inReadSnapshot(a.db, (tx) =>
      readStatementInputs(tx, world.practiceId, "2026-12", async () => {
        // Commits on another connection after the snapshot exists (receipts already read, outstanding not yet).
        committed = await paymentRow(world.practiceId, invoice, world.mt, "2026-12-14", 24_000);
      }),
    );
    expect(await countOf("payments", "id = $1", [committed])).toBe(1);
    const during = buildStatement(inputs);
    expect(during.current.receiptsCents).toBe(0);
    expect(during.current.outstandingGrossCents).toBe(124_000);
    expect(during.ledger.clients).toEqual([]);

    const after = json<FinanceStatementResponse>(await req(a, "np", "GET", "/finance/statement"));
    expect(after.current.receiptsCents).toBe(24_000);
    expect(after.current.outstandingGrossCents).toBe(100_000);
  });

  it("answers 500 with no figures when the view row cannot be written after the snapshot", async () => {
    const a = await start();
    audit.failing = true;
    const res = await req(a, "np", "GET", "/finance/statement");
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain("receipts");
  });
});

describe("the amount bounds", () => {
  const tooLarge = { code: "validation.failed", errors: [{ path: "netCents", code: "amount.too-large" }] };

  it("records a net whose gross is exactly 2 147 483 647 and refuses one cent more with 400 amount.too-large at netCents", async () => {
    const a = await start();
    const base = { clientId: world.client, issuedOn: "2026-12-14" };
    const max = await req(a, "np", "POST", "/invoices", { ...base, externalNumber: "Α-MAX", netCents: 1_731_841_651 });
    expect(max.statusCode).toBe(201);
    expect(json<Invoice>(max).grossCents).toBe(2_147_483_647);
    const over = await req(a, "np", "POST", "/invoices", { ...base, externalNumber: "Α-OVER", netCents: 1_731_841_652 });
    expect(over.statusCode).toBe(400);
    expect(json<{ code: string; errors: unknown[] }>(over)).toMatchObject(tooLarge);
    expect(await countOf("invoices", "external_number = 'Α-OVER'")).toBe(0);
    expect(await countOf("invoices")).toBe(1);
  });

  it("holds the same edge at a 0 % rate: 2 147 483 647 is accepted, 2 147 483 648 is refused", async () => {
    const a = await start();
    const base = { clientId: world.client, issuedOn: "2026-12-14", vatRateBp: 0 };
    const max = await req(a, "np", "POST", "/invoices", { ...base, externalNumber: "Α-Z0", netCents: 2_147_483_647 });
    expect(max.statusCode).toBe(201);
    expect(json<Invoice>(max).grossCents).toBe(2_147_483_647);
    const over = await req(a, "np", "POST", "/invoices", { ...base, externalNumber: "Α-Z1", netCents: 2_147_483_648 });
    expect(over.statusCode).toBe(400);
    expect(json<{ code: string; errors: unknown[] }>(over)).toMatchObject(tooLarge);
    expect(await countOf("invoices", "external_number = 'Α-Z1'")).toBe(0);
  });

  it("refuses a payment above int4 with 400 amount.too-large at amountCents and stores nothing", async () => {
    const a = await start();
    const invoice = await invoiceRow(world.practiceId, world.client, world.mt, "Α-1", "2026-12-01", 100_000);
    const res = await req(a, "np", "POST", `/invoices/${invoice}/payments`, { receivedOn: "2026-12-14", amountCents: 2_147_483_648 });
    expect(res.statusCode).toBe(400);
    expect(json<{ code: string; errors: unknown[] }>(res)).toMatchObject({ code: "validation.failed", errors: [{ path: "amountCents", code: "amount.too-large" }] });
    expect(await countOf("payments")).toBe(0);
    expect(audit.entries).toEqual([]);
  });
});

describe("client export and deletion helpers", () => {
  it("lists and deletes one client's invoices and payments without touching anyone else's", async () => {
    await start();
    const other = await clientRow(world.practiceId, "Άλλος ΑΕ", world.mt);
    const first = await invoiceRow(world.practiceId, world.client, world.mt, "Α-1", "2026-12-01", 100_000);
    const second = await invoiceRow(world.practiceId, world.client, world.mt, "Α-2", "2026-12-02", 100_000);
    const kept = await invoiceRow(world.practiceId, other, world.mt, "Α-3", "2026-12-03", 100_000);
    await paymentRow(world.practiceId, first, world.mt, "2026-12-04", 1000);
    await paymentRow(world.practiceId, kept, world.mt, "2026-12-04", 1000);
    const db = (app as FastifyInstance).db;

    const listed = await financeRepo.listForClient(db, world.practiceId, world.client);
    expect(listed.invoices.map((i) => i.id).sort()).toEqual([first, second].sort());
    expect(listed.payments.map((p) => p.invoiceId)).toEqual([first]);
    expect((await financeRepo.listForClient(db, world.otherPracticeId, world.client)).invoices).toEqual([]);

    expect(await withTransaction(db, (tx) => financeRepo.deleteForClient(tx, world.otherPracticeId, world.client))).toBe(0);
    expect(await withTransaction(db, (tx) => financeRepo.deleteForClient(tx, world.practiceId, world.client))).toBe(2);
    expect(await countOf("invoices", "client_id = $1", [world.client])).toBe(0);
    expect(await countOf("payments", "invoice_id = $1", [first])).toBe(0);
    expect(await countOf("invoices", "id = $1", [kept])).toBe(1);
    expect(await countOf("payments", "invoice_id = $1", [kept])).toBe(1);
  });
});
