"use client";
// Receipts per month with a bar each. The amount is written in every row, so neither the colour nor the length of a bar is
// the only way to read it; the running month says that it is not complete.
import { formatDateShort, formatMoney, type FinanceStatementResponse } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { Ledger } from "@/components/ui";
import { monthKey } from "./months";
import styles from "./finance.module.css";

export function ReceiptsTable({ receipts, businessDate }: { receipts: FinanceStatementResponse["receipts"]; businessDate: string | null }) {
  const t = useTranslations("finance");
  const largest = receipts.reduce((max, row) => Math.max(max, row.cents), 0);
  return (
    <section aria-labelledby="fin-receipts">
      <h2 id="fin-receipts" className={styles.sectionTitle}>
        {t("receipts.heading")}
      </h2>
      <Ledger caption={t("receipts.heading")} className={`${styles.fin} ${styles.receipts}`}>
        {receipts.map((row) => (
          <tr key={row.month}>
            <th scope="row">
              {t(`months.${monthKey(row.month)}`)}
              {row.partial ? (
                <>
                  {" "}
                  <span className="small muted">
                    {businessDate ? t("receipts.untilDate", { date: formatDateShort(businessDate) }) : t("receipts.running")}
                  </span>
                </>
              ) : null}
            </th>
            <td className={styles.barCell}>
              {/* The bar only draws the amount of the next cell, as a share of the largest month. */}
              <span aria-hidden="true" className={styles.bar} style={{ width: `${largest > 0 ? Math.round((row.cents * 100) / largest) : 0}%` }} />
            </td>
            <td className="r num">{formatMoney(row.cents)}</td>
          </tr>
        ))}
      </Ledger>
    </section>
  );
}
