// Recorded invoices and their payments (SPEC §9): the 7 invoices of the prototype's finance table with their
// payments, plus 4 older paid invoices (Α-0352, Α-0358, Α-0364, Α-0371) so that six months of receipts exist.
// Amounts are net cents; the seed adds 24 % VAT. Dates are on the prototype's reference day (2026-12-14) and are
// shifted to the seed day like every other seed date. The older invoices are not in the prototype: their amounts are
// chosen so that each month from July to October has receipts near the prototype's monthly figures.

import { grossCents } from "@nomodesk/shared";

export interface SeedPayment {
  receivedOn: string;
  amountCents: number;
}

export interface SeedInvoice {
  number: string;
  issuedOn: string;
  clientKey: string;
  netCents: number;
  payments: readonly SeedPayment[];
}

const paidInFull = (netCents: number, receivedOn: string): readonly SeedPayment[] => [
  { receivedOn, amountCents: grossCents(netCents, 2400) },
];

export const SEED_INVOICES: readonly SeedInvoice[] = [
  { number: "Α-0407", issuedOn: "2026-12-10", clientKey: "c2", netCents: 80_000, payments: [] },
  // Partly paid: 2 000,00 received three days before the reference day.
  {
    number: "Α-0405",
    issuedOn: "2026-12-05",
    clientKey: "c7",
    netCents: 450_000,
    payments: [{ receivedOn: "2026-12-11", amountCents: 200_000 }],
  },
  { number: "Α-0401", issuedOn: "2026-11-30", clientKey: "c3", netCents: 248_000, payments: [] },
  { number: "Α-0398", issuedOn: "2026-11-30", clientKey: "c1", netCents: 310_000, payments: paidInFull(310_000, "2026-12-09") },
  { number: "Α-0392", issuedOn: "2026-10-31", clientKey: "c1", netCents: 290_000, payments: paidInFull(290_000, "2026-11-20") },
  { number: "Α-0389", issuedOn: "2026-10-31", clientKey: "c4", netCents: 120_000, payments: paidInFull(120_000, "2026-11-12") },
  { number: "Α-0379", issuedOn: "2026-10-15", clientKey: "c8", netCents: 65_000, payments: paidInFull(65_000, "2026-10-28") },
  { number: "Α-0371", issuedOn: "2026-09-30", clientKey: "c7", netCents: 1_030_000, payments: paidInFull(1_030_000, "2026-10-14") },
  { number: "Α-0364", issuedOn: "2026-08-31", clientKey: "c1", netCents: 915_000, payments: paidInFull(915_000, "2026-09-15") },
  { number: "Α-0358", issuedOn: "2026-07-31", clientKey: "c3", netCents: 340_000, payments: paidInFull(340_000, "2026-08-13") },
  { number: "Α-0352", issuedOn: "2026-06-30", clientKey: "c1", netCents: 790_000, payments: paidInFull(790_000, "2026-07-14") },
];
