"use client";
// The recorded invoices: number, date, client, net, received (with VAT) and status as a word, never colour alone. Receipts are
// recorded from a row; deleting an invoice is offered to administrators only.
import { formatDate, formatDateShort, formatMoney, type Invoice } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button, Ledger } from "@/components/ui";
import { DeleteInvoiceDialog } from "./DeleteInvoiceDialog";
import { PaymentDialog } from "./PaymentDialog";
import styles from "./finance.module.css";

export interface InvoicesLedgerProps {
  invoices: Invoice[];
  /** The year of the statement: dates of other years carry theirs. */
  year: string;
  isAdmin: boolean;
}

/* eslint-disable jsx-a11y/no-interactive-element-to-noninteractive-role -- the stylesheet re-displays these rows as stacked cards
   on a phone, which can make a browser drop the table semantics; the roles name them again (Ledger explicitRoles). */
export function InvoicesLedger({ invoices, year, isAdmin }: InvoicesLedgerProps) {
  const t = useTranslations("finance");
  const [paying, setPaying] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusAfterDelete = useRef(false);
  // The row that held the delete button is gone. The focus is placed after the render that closes the dialog (which
  // makes the page interactive again), on the heading of the table.
  useEffect(() => {
    if (deleting === null && focusAfterDelete.current) {
      focusAfterDelete.current = false;
      heading.current?.focus();
    }
  }, [deleting]);
  // The dialogs read the invoice from the list, so a refetch shows the new balance and a delete closes them.
  const payingInvoice = invoices.find((invoice) => invoice.id === paying);
  const deletingInvoice = invoices.find((invoice) => invoice.id === deleting);
  return (
    <section aria-labelledby="fin-invoices">
      <h2 id="fin-invoices" ref={heading} tabIndex={-1} className={styles.sectionTitle}>
        {t("invoices.heading")}
      </h2>
      <Ledger
        caption={t("invoices.heading")}
        className={`${styles.fin} ${styles.invoices}`}
        explicitRoles
        head={
          <tr role="row">
            <th scope="col" role="columnheader">{t("invoices.number")}</th>
            <th scope="col" role="columnheader">{t("invoices.date")}</th>
            <th scope="col" role="columnheader">{t("invoices.client")}</th>
            <th scope="col" role="columnheader" className="r">
              {t("invoices.net")}
            </th>
            <th scope="col" role="columnheader" className="r">
              {t("invoices.paid")}
            </th>
            <th scope="col" role="columnheader">{t("invoices.status")}</th>
            <th scope="col" role="columnheader">
              <span className="sr-only">{t("invoices.actions")}</span>
            </th>
          </tr>
        }
      >
        {invoices.length === 0 ? (
          <tr role="row">
            <td role="cell" colSpan={7} className={styles.none}>
              {t("invoices.empty")}
            </td>
          </tr>
        ) : (
          invoices.map((invoice) => {
            const open = invoice.grossCents - invoice.paidCents;
            return (
              <tr key={invoice.id} role="row">
                <th scope="row" role="rowheader" className="num">
                  {invoice.externalNumber}
                </th>
                <td role="cell" className={`num ${styles.dt}`} data-label={t("invoices.date")}>
                  {invoice.issuedOn.startsWith(year) ? formatDateShort(invoice.issuedOn) : formatDate(invoice.issuedOn)}
                </td>
                <td role="cell" className={styles.cl}>
                  {invoice.clientShortName ?? invoice.clientName}
                </td>
                <td role="cell" className={`r num ${styles.net}`} data-label={t("invoices.net")}>
                  <span>
                    {formatMoney(invoice.netCents)}
                    <span className={`small muted ${styles.gross}`}>
                      {t("invoices.gross", { amount: formatMoney(invoice.grossCents) })}
                    </span>
                  </span>
                </td>
                <td role="cell" className={`r num ${styles.paid}`} data-label={t("invoices.paid")}>
                  <span>{formatMoney(invoice.paidCents)}</span>
                </td>
                <td role="cell" className={`${styles.st} ${invoice.status === "paid" ? styles.ok : styles.open}`}>
                  {t(`status.${invoice.status}`)}
                </td>
                <td role="cell" className={styles.ac}>
                  <div className={styles.actions}>
                    {open > 0 ? (
                      <Button variant="compact" onClick={() => setPaying(invoice.id)}>
                        {t("payment.button")}
                        <span className="sr-only">: {invoice.externalNumber}</span>
                      </Button>
                    ) : isAdmin && invoice.payments.length > 0 ? (
                      <Button variant="compact" onClick={() => setPaying(invoice.id)}>
                        {t("payment.show")}
                        <span className="sr-only">: {invoice.externalNumber}</span>
                      </Button>
                    ) : null}
                    {isAdmin ? (
                      <Button variant="compact" onClick={() => setDeleting(invoice.id)}>
                        {t("delete.button")}
                        <span className="sr-only">: {invoice.externalNumber}</span>
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            );
          })
        )}
      </Ledger>
      {payingInvoice ? (
        <PaymentDialog invoice={payingInvoice} isAdmin={isAdmin} onClose={() => setPaying(null)} />
      ) : null}
      {deletingInvoice ? (
        <DeleteInvoiceDialog
          invoice={deletingInvoice}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            focusAfterDelete.current = true;
          }}
        />
      ) : null}
    </section>
  );
}
/* eslint-enable jsx-a11y/no-interactive-element-to-noninteractive-role */
