"use client";
// The statement of the month in one sentence (S-WEB-15a): billable time and its worth, non-billable time, receipts and the
// gross amount still open over all recorded invoices. Every figure comes from the API as integer cents or minutes and is
// only formatted here.
import { formatHours, formatMoney, type FinanceStatementResponse } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { monthKey } from "./months";
import styles from "./finance.module.css";

export function Statement({ data }: { data: FinanceStatementResponse }) {
  const t = useTranslations("finance");
  const { current } = data;
  return (
    <p className={`serif ${styles.statement}`}>
      {t.rich("statement", {
        month: t(`monthsAccusative.${monthKey(data.month)}`),
        billable: formatHours(current.billableMinutes),
        billableAmount: formatMoney(current.billableAmountCents),
        nonBillable: formatHours(current.nonBillableMinutes),
        receipts: formatMoney(current.receiptsCents),
        outstanding: formatMoney(current.outstandingGrossCents),
        b: (chunks) => <b>{chunks}</b>,
      })}
    </p>
  );
}
