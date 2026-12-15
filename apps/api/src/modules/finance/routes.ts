// The finance module (SPEC §3.1, §4.3, §5, §6.1, §7, ADR-12): `GET /finance/statement`, `GET /invoices`,
// `POST /invoices`, `POST /invoices/:invoiceId/payments` (every user) and `DELETE /invoices/:invoiceId`,
// `DELETE /payments/:paymentId` (admin only: the default-deny hook answers 403 before the handler, and the handler checks
// again). Invoices are issued in the practice's accounting program and only recorded here.
//
// Audit (SPEC §7): the statement is a `view` of `finance` and the invoice list a `view` of `invoices` (it carries client
// names), each written before the answer (a failed insert answers 500 with no data). Every write runs in one transaction
// with exactly one row: `create` / `delete` of `invoice` or `payment` with the row's id and the client id; `meta` holds
// field names and counts only, never a number, an amount or a note. Nothing here logs a client name or a note.
import { PROBLEM_CODES, routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { withTransaction } from "../../db/client.js";
import { auditEntryFor } from "../../lib/audit.js";
import { problem } from "../../lib/problem.js";
import { defineRoute } from "../../lib/route.js";
import type { AuthContext } from "../../lib/types.js";
import { requireAuth } from "../practice/auth.js";
import { assertSingleLineText } from "../search/text.js";
import { financeRepo } from "./repo.js";
import { inReadSnapshot, readStatementInputs } from "./reads.js";
import { assertNetFits, buildStatement, invoiceFields, monthOfDate, multilineTextFault, PAYMENT_FIELDS, toInvoiceList } from "./service.js";
import { financeWrites } from "./writes.js";

function requireAdmin(auth: AuthContext): void {
  if (!auth.isAdmin) throw problem(403, PROBLEM_CODES.forbidden);
}

/** The invoice note may span lines; every other text rule of SPEC §5.2 still applies. */
function assertNoteText(note: string | null | undefined): void {
  const fault = typeof note === "string" ? multilineTextFault(note) : null;
  if (fault) throw problem(400, PROBLEM_CODES.validation, { errors: [{ path: "note", code: fault }] });
}

export default async function financeRoutes(app: FastifyInstance): Promise<void> {
  defineRoute(app, routes.financeStatement, async (request) => {
    const auth = requireAuth(request);
    const month = monthOfDate(app.clock.today());
    // One read-only REPEATABLE READ snapshot for every figure; the `view` row is written after it commits and before
    // the answer (a read-only transaction cannot hold the insert), so a failed audit insert still answers 500 with no data.
    const inputs = await inReadSnapshot(app.db, (tx) => readStatementInputs(tx, auth.practiceId, month));
    const statement = buildStatement(inputs);

    await app.audit.record(
      app.db,
      auditEntryFor(request, {
        action: "view",
        entityType: "finance",
        meta: {
          clientCount: statement.ledger.clients.length,
          invoiceCount: statement.ledger.clients.reduce((n, c) => n + c.invoices.length, 0),
        },
      }),
    );
    return statement;
  });

  defineRoute(app, routes.invoicesList, async (request) => {
    const auth = requireAuth(request);
    const { clientId } = request.query;
    const rows = await financeRepo.listInvoices(app.db, auth.practiceId, clientId);
    const paid = await financeRepo.paymentsOf(app.db, auth.practiceId, rows.map((r) => r.id));
    const list = toInvoiceList(rows, paid);

    await app.audit.record(
      app.db,
      auditEntryFor(request, {
        action: "view",
        entityType: "invoices",
        clientId: clientId && rows.length > 0 ? clientId : null,
        meta: { count: list.length },
      }),
    );
    return { invoices: list };
  });

  defineRoute(app, routes.invoiceRecord, async (request) => {
    const auth = requireAuth(request);
    const body = request.body;
    assertSingleLineText({ externalNumber: body.externalNumber });
    assertNoteText(body.note);
    assertNetFits(body.netCents, body.vatRateBp);
    return withTransaction(app.db, async (tx) => {
      const { invoice, values } = await financeWrites.recordInvoice(tx, auth, body);
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "create",
          entityType: "invoice",
          entityId: invoice.id,
          clientId: invoice.clientId,
          meta: { fields: invoiceFields(values) },
        }),
      );
      return invoice;
    });
  });

  defineRoute(app, routes.paymentRecord, async (request) => {
    const auth = requireAuth(request);
    const { invoiceId } = request.params;
    return withTransaction(app.db, async (tx) => {
      const { invoice, paymentId, clientId } = await financeWrites.recordPayment(tx, auth, invoiceId, request.body);
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "create",
          entityType: "payment",
          entityId: paymentId,
          clientId,
          meta: { fields: [...PAYMENT_FIELDS] },
        }),
      );
      return invoice;
    });
  });

  defineRoute(app, routes.invoiceDelete, async (request) => {
    const auth = requireAuth(request);
    requireAdmin(auth);
    const { invoiceId } = request.params;
    await withTransaction(app.db, async (tx) => {
      const { clientId, paymentCount } = await financeWrites.deleteInvoice(tx, auth, invoiceId);
      await app.audit.record(
        tx,
        auditEntryFor(request, { action: "delete", entityType: "invoice", entityId: invoiceId, clientId, meta: { paymentCount } }),
      );
    });
  });

  defineRoute(app, routes.paymentDelete, async (request) => {
    const auth = requireAuth(request);
    requireAdmin(auth);
    const { paymentId } = request.params;
    await withTransaction(app.db, async (tx) => {
      const { clientId } = await financeWrites.deletePayment(tx, auth, paymentId);
      await app.audit.record(
        tx,
        auditEntryFor(request, { action: "delete", entityType: "payment", entityId: paymentId, clientId }),
      );
    });
  });
}
