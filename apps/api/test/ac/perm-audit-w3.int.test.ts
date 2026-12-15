// Wave 3 acceptance tests that run over the routes of several cards (SPEC §5, §6.1, §7): every admin route refuses a
// non-admin, every user and admin route refuses an anonymous caller, and the calendar, finance, administration and export
// routes each write exactly one audit row of the documented shape. The route table is SPEC section 5, cross-checked
// against the route table of the shared package so a route added later cannot escape the check.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LightMyRequestResponse } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { routes } from "@nomodesk/shared";
import type { Invoice, InviteUserResponse, Category, Template, Person } from "@nomodesk/shared";
import type { AuditEntry } from "../../src/lib/audit.js";
import type { TestApp } from "../helpers/index.js";
import { MemoryStore } from "../helpers/ac/store.js";
import { body, call, categoryIdByName, clientIdByShortName, officeWorld, seededWorld, TODAY } from "../helpers/ac/wave2.js";
import { digestTables, routeLabel, SPEC_ROUTES, withPlaceholders, type RouteRow } from "../helpers/ac/wave3-office.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

/** The non-public entries of the shared route table, as `METHOD path (level)`. */
const sharedRoutes = (): string[] =>
  Object.values(routes)
    .filter((r) => r.auth !== "public")
    .map((r) => `${r.method} ${r.path} (${r.auth})`)
    .sort();

const specRoutes = (rows: readonly RouteRow[]): string[] => rows.map((r) => `${routeLabel(r)} (${r.level})`).sort();

const payloadOf = (row: RouteRow): unknown => (row.method === "GET" || row.method === "DELETE" ? undefined : {});

describe("AC-PERM-2: admin routes refuse a non-admin", () => {
  it("AC-PERM-2: NP gets 403 from every route marked admin and no row of any table changes", async () => {
    const w = await officeWorld();
    app = w.app;
    const adminRoutes = SPEC_ROUTES.filter((r) => r.level === "admin");
    expect(sharedRoutes().filter((r) => !specRoutes(SPEC_ROUTES).includes(r)), "every route of the shared package is in the table of SPEC section 5").toEqual([]);
    expect(adminRoutes.length).toBeGreaterThanOrEqual(18);

    const before = await digestTables();
    const offenders: string[] = [];
    for (const row of adminRoutes) {
      const res = await call(w.app, "np", row.method, withPlaceholders(row.path), payloadOf(row));
      if (res.statusCode !== 403) offenders.push(`${routeLabel(row)} answered ${res.statusCode}`);
    }
    expect(offenders, "every admin route answers 403 to NP").toEqual([]);
    expect(await digestTables(), "no data has changed").toEqual(before);
  });
});

describe("AC-PERM-4: every route needs a session", () => {
  it("AC-PERM-4: without a session every route marked user or admin answers 401", async () => {
    const w = await officeWorld();
    app = w.app;
    expect(sharedRoutes().filter((r) => !specRoutes(SPEC_ROUTES).includes(r)), "every route of the shared package is in the table of SPEC section 5").toEqual([]);
    expect(SPEC_ROUTES.length).toBeGreaterThanOrEqual(60);

    const offenders: string[] = [];
    for (const row of SPEC_ROUTES) {
      const res = await call(w.app, null, row.method, withPlaceholders(row.path), payloadOf(row));
      if (res.statusCode !== 401) offenders.push(`${routeLabel(row)} answered ${res.statusCode}`);
    }
    expect(offenders, "every user and admin route answers 401 without a session").toEqual([]);
  });
});

const NET = 1_234_567;
const SECRET_TEXTS = [
  String(NET), "Τ-9101", "giorgos.dimou@office.example.test", "Γιώργος Δήμου", "Ναυτικό", "Μοναδικός τίτλος βήματος προτύπου",
  "Πρότυπο καταγραφής", "Εξωτερικός Συνεργάτης Καταγραφής", "exo.synergatis@office.example.test",
];
const META_KEY = /^(fields|count|length|[a-z]+Count|[a-z]+Length)$/;

describe("AC-AUDIT-11: the office routes are audited once each", () => {
  it("AC-AUDIT-11: calendar and finance views, an invoice and payment recorded by NP, and MT's deletions, category, template, invitation, rate change, deactivation, external associate and client export each add exactly one audit row with ids and field names only", async () => {
    const store = new MemoryStore();
    const w = await seededWorld({ storage: store, config: { STORAGE_DRIVER: "fs", STORAGE_FS_DIR: mkdtempSync(join(tmpdir(), "nomodesk-w3-")) } as never });
    app = w.app;
    const audit = w.app.recordedAudit!;
    const clientId = await clientIdByShortName("ΒΟΡΤΥΠ");
    const categoryId = await categoryIdByName("Ενοχικό");

    const step = async (name: string, run: () => Promise<LightMyRequestResponse>, status: number, actor: { id: string }) => {
      audit.clear();
      const res = await run();
      expect(res.statusCode, `${name}: status`).toBe(status);
      expect(audit.entries, `${name}: exactly one audit row`).toHaveLength(1);
      const row = audit.entries[0] as AuditEntry;
      expect(row, `${name}: practice and actor`).toMatchObject({ practiceId: w.practiceId, actorPersonId: actor.id });
      for (const key of Object.keys(row.meta ?? {})) expect(key, `${name}: meta key ${key}`).toMatch(META_KEY);
      const text = JSON.stringify(row);
      for (const secret of SECRET_TEXTS) expect(text, `${name}: the row must not hold "${secret}"`).not.toContain(secret);
      return { row, res };
    };

    const calendar = await step("calendar", () => call(w.app, "np", "GET", "/calendar?from=2026-12-01&to=2026-12-31"), 200, w.np);
    expect(calendar.row).toMatchObject({ action: "view", entityType: "calendar" });
    const finance = await step("statement", () => call(w.app, "np", "GET", "/finance/statement"), 200, w.np);
    expect(finance.row).toMatchObject({ action: "view", entityType: "finance" });

    const invoice = await step("invoice", () => call(w.app, "np", "POST", "/invoices", { clientId, externalNumber: "Τ-9101", issuedOn: TODAY, netCents: NET }), 201, w.np);
    const recorded = body<Invoice>(invoice.res);
    expect(invoice.row).toMatchObject({ action: "create", entityType: "invoice", entityId: recorded.id });
    const payment = await step("payment", () => call(w.app, "np", "POST", `/invoices/${recorded.id}/payments`, { receivedOn: TODAY, amountCents: 1_000_000 }), 200, w.np);
    const paymentId = body<Invoice>(payment.res).payments[0]?.id;
    expect(paymentId, "the payment has an id").toBeDefined();
    expect(payment.row).toMatchObject({ action: "create", entityType: "payment", entityId: paymentId });

    const deletedPayment = await step("delete payment", () => call(w.app, "mt", "DELETE", `/payments/${paymentId}`), 204, w.mt);
    expect(deletedPayment.row).toMatchObject({ action: "delete", entityType: "payment", entityId: paymentId });
    const deletedInvoice = await step("delete invoice", () => call(w.app, "mt", "DELETE", `/invoices/${recorded.id}`), 204, w.mt);
    expect(deletedInvoice.row).toMatchObject({ action: "delete", entityType: "invoice", entityId: recorded.id });

    const category = await step("category", () => call(w.app, "mt", "POST", "/categories", { name: "Ναυτικό", groupName: "Εμπορικό" }), 201, w.mt);
    expect(category.row).toMatchObject({ action: "create", entityType: "category", entityId: body<Category>(category.res).id });
    const template = await step("template", () => call(w.app, "mt", "POST", "/templates", {
      categoryId, name: "Πρότυπο καταγραφής", anchors: [],
      steps: [{ title: "Μοναδικός τίτλος βήματος προτύπου", howNote: null, anchorLabel: null, offsetValue: 3, offsetUnit: "days", ownerMode: "lead", isDeadline: false }],
    }), 201, w.mt);
    expect(template.row).toMatchObject({ action: "create", entityType: "template", entityId: body<Template>(template.res).id });

    const invited = await step("invite", () => call(w.app, "mt", "POST", "/users", {
      fullName: "Γιώργος Δήμου", email: "giorgos.dimou@office.example.test", roleTitle: "Δικηγόρος", defaultRateCents: 9000,
    }), 201, w.mt);
    const userId = body<InviteUserResponse>(invited.res).user.id;
    expect(invited.row).toMatchObject({ action: "invite", entityType: "person", entityId: userId });
    const rate = await step("rate", () => call(w.app, "mt", "PATCH", `/users/${userId}`, { defaultRateCents: 12_000 }), 200, w.mt);
    expect(rate.row).toMatchObject({ action: "rate_change", entityType: "person", entityId: userId });
    const deactivated = await step("deactivate", () => call(w.app, "mt", "PATCH", `/users/${userId}`, { active: false }), 200, w.mt);
    expect(deactivated.row).toMatchObject({ action: "deactivate", entityType: "person", entityId: userId });

    const external = await step("external", () => call(w.app, "mt", "POST", "/externals", {
      fullName: "Εξωτερικός Συνεργάτης Καταγραφής", roleTitle: "Δικηγόρος", email: "exo.synergatis@office.example.test",
    }), 201, w.mt);
    expect(external.row).toMatchObject({ action: "create", entityType: "person", entityId: body<Person>(external.res).id });

    const exported = await step("export", () => call(w.app, "mt", "GET", `/clients/${clientId}/export`), 200, w.mt);
    expect(exported.row).toMatchObject({ action: "export", entityType: "client", entityId: clientId, clientId });
  });
});
