// The statement's reads in one snapshot (SPEC §5, ADR-12). The five reads run one after the other inside a single
// read-only REPEATABLE READ transaction: every read sees the database as of the first one, so a payment committing in
// between shows up in receipts and outstanding together or in neither, and one request holds one pool connection.
import type { Db, Tx } from "../../db/client.js";
import { financeRepo } from "./repo.js";
import { dateRangeOf, LEDGER_MONTHS, monthsEndingWith, RECEIPT_MONTHS, type StatementInput } from "./service.js";

/** Runs `fn` in a read-only REPEATABLE READ transaction (one snapshot, one connection). */
export function inReadSnapshot<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(fn, { isolationLevel: "repeatable read", accessMode: "read only" });
}

/**
 * The inputs of {@link buildStatement} for the civil month `month`, read sequentially on `tx`. `afterFirstRead` is a
 * test seam: it runs once the snapshot exists (after the receipts read), so a test can commit a concurrent write there.
 */
export async function readStatementInputs(
  tx: Tx,
  practiceId: string,
  month: string,
  afterFirstRead?: () => Promise<void>,
): Promise<StatementInput> {
  const ledgerMonths = monthsEndingWith(month, LEDGER_MONTHS);
  const receiptMonths = monthsEndingWith(month, RECEIPT_MONTHS);
  const ledger = dateRangeOf(ledgerMonths[0] as string, month);
  const current = dateRangeOf(month, month);
  const receiptRange = dateRangeOf(receiptMonths[0] as string, month);

  const receipts = await financeRepo.receiptsByMonth(tx, practiceId, receiptRange.from, receiptRange.to);
  if (afterFirstRead) await afterFirstRead();
  const outstandingGrossCents = await financeRepo.outstandingGross(tx, practiceId);
  const ledgerInvoices = await financeRepo.invoicesIssuedBetween(tx, practiceId, ledger.from, ledger.to);
  const billable = await financeRepo.billableGroups(tx, practiceId, ledger.from, ledger.to);
  const nonBillableMinutes = await financeRepo.nonBillableMinutes(tx, practiceId, current.from, current.to);
  return { month, billable, nonBillableMinutes, receipts, outstandingGrossCents, ledgerInvoices };
}
