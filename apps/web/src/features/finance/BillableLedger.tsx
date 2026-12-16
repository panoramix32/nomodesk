"use client";
// Billable time per client and month, with the invoices of the client issued in those months (S-WEB-15a). The client column
// stays in view when the table scrolls sideways inside its own container at a narrow width.
import { formatHours, formatMoney, type FinanceStatementResponse } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { Ledger } from "@/components/ui";
import { monthKey } from "./months";
import styles from "./finance.module.css";

type Ledgerdata = FinanceStatementResponse["ledger"];

export function BillableLedger({ ledger }: { ledger: Ledgerdata }) {
  const t = useTranslations("finance");
  const columns = ledger.months.length + 2;
  const section = useRef<HTMLElement>(null);
  const empty = ledger.clients.length === 0;
  // On a phone the table is wider than its container and scrolls inside it. It opens scrolled to the end, so the running month
  // and the invoices are in view; the earlier months are one swipe to the left (the client column stays in view). With no
  // rows there is nothing to scroll to and the table fits its container, so the empty message stays whole.
  useEffect(() => {
    if (empty) return;
    const scroller = section.current?.querySelector<HTMLElement>(".tw");
    if (scroller && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 640px)").matches) {
      scroller.scrollLeft = scroller.scrollWidth;
    }
  }, [ledger, empty]);
  // Rows follow the name that is shown (the short name when there is one), so the order can be read at a glance.
  const label = (client: Ledgerdata["clients"][number]) => client.clientShortName ?? client.clientName;
  const clients = [...ledger.clients].sort((a, b) => label(a).localeCompare(label(b), "el"));
  const cell = (minutes: number, cents: number) =>
    t("billable.cell", { hours: formatHours(minutes), amount: formatMoney(cents) });
  return (
    <section ref={section} aria-labelledby="fin-billable">
      <h2 id="fin-billable" className={styles.sectionTitle}>
        {t("billable.heading")}
      </h2>
      <Ledger
        caption={t("billable.heading")}
        className={`${styles.fin} ${styles.billable} ${empty ? styles.billableEmpty : ""}`}
        head={
          <tr>
            <th scope="col">{t("billable.client")}</th>
            {ledger.months.map((month) => (
              <th key={month} scope="col" className="r">
                {t(`months.${monthKey(month)}`)}
              </th>
            ))}
            <th scope="col">{t("billable.invoices")}</th>
          </tr>
        }
        foot={
          <tr>
            <th scope="row">{t("billable.total")}</th>
            {ledger.totals.map((total) => (
              <td key={total.month} className="r num">
                {cell(total.billableMinutes, total.billableAmountCents)}
              </td>
            ))}
            <td />
          </tr>
        }
      >
        {clients.length === 0 ? (
          <tr>
            <td colSpan={columns} className={styles.none}>
              {t("billable.empty")}
            </td>
          </tr>
        ) : (
          clients.map((client) => (
            <tr key={client.clientId}>
              <th scope="row">
                <Link href={`/clients/${client.clientId}`}>{label(client)}</Link>
              </th>
              {client.months.map((month) => (
                <td key={month.month} className="r num">
                  {month.billableMinutes > 0 || month.billableAmountCents > 0 ? (
                    cell(month.billableMinutes, month.billableAmountCents)
                  ) : (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">{t("billable.noTime")}</span>
                    </>
                  )}
                </td>
              ))}
              <td className={styles.invoiceCell}>
                {client.invoices.length === 0 ? (
                  <>
                    <span aria-hidden="true">—</span>
                    <span className="sr-only">{t("billable.noInvoices")}</span>
                  </>
                ) : (
                  client.invoices.map((invoice) => (
                    <div key={invoice.id} className={styles.invoiceLine}>
                      <span className="num">{invoice.externalNumber}</span>{" "}
                      <span className={invoice.status === "paid" ? styles.ok : styles.open}>
                        {t(`status.${invoice.status}`)}
                      </span>
                    </div>
                  ))
                )}
              </td>
            </tr>
          ))
        )}
      </Ledger>
    </section>
  );
}
