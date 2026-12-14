// Recorded invoices with 24 % VAT and their payments (SPEC §9).
import { grossCents } from "@nomodesk/shared";
import { invoices, payments } from "../../db/schema/finance.js";
import { idOf, type SeedStep } from "../context.js";
import { SEED_INVOICES } from "../data/finance.js";
import { shiftDate } from "../dates.js";

const step: SeedStep = async (ctx) => {
  const practiceId = idOf(ctx, "practice");
  const createdBy = idOf(ctx, "MT");

  const created = await ctx.db
    .insert(invoices)
    .values(
      SEED_INVOICES.map((invoice) => ({
        practiceId,
        clientId: idOf(ctx, invoice.clientKey),
        externalNumber: invoice.number,
        issuedOn: shiftDate(ctx.today, invoice.issuedOn),
        netCents: invoice.netCents,
        vatRateBp: 2400,
        grossCents: grossCents(invoice.netCents, 2400),
        createdBy,
      })),
    )
    .returning({ id: invoices.id, externalNumber: invoices.externalNumber });

  await ctx.db.insert(payments).values(
    SEED_INVOICES.flatMap((invoice) => {
      const invoiceId = (created.find((row) => row.externalNumber === invoice.number) as { id: string }).id;
      return invoice.payments.map((p) => ({
        practiceId,
        invoiceId,
        receivedOn: shiftDate(ctx.today, p.receivedOn),
        amountCents: p.amountCents,
        createdBy,
      }));
    }),
  );
};

export default step;
