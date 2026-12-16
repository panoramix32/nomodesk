"use client";
// Finance (S-WEB-15): the statement of the month, billable time per client, the recorded invoices with their receipts and
// the receipts per month. Invoices are issued in the accounting program; nothing here issues, prints or sends one.
import { formatDateShort } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { QueryBoundary } from "@/components/ui";
import { useMe } from "@/lib/me";
import { BillableLedger } from "./BillableLedger";
import { InvoicesLedger } from "./InvoicesLedger";
import { ReceiptsTable } from "./ReceiptsTable";
import { RecordInvoiceForm } from "./RecordInvoiceForm";
import { Statement } from "./Statement";
import { useBusinessDate, useInvoices, useStatement } from "./queries";
import styles from "./finance.module.css";

export function FinanceScreen() {
  const t = useTranslations("finance");
  const formId = useId();
  const invoker = useRef<HTMLButtonElement>(null);
  const [formOpen, setFormOpen] = useState(false);
  const statement = useStatement();
  const invoices = useInvoices();
  const me = useMe();
  const businessDate = useBusinessDate().data?.businessDate ?? null;
  // Until the role is known no admin control is drawn; the API decides every delete in any case.
  const isAdmin = me.data?.person.isAdmin === true;

  return (
    <>
      <div className="ph">
        <div>
          <div className={`kicker ${styles.kicker}`}>
            {businessDate ? t("kicker", { date: formatDateShort(businessDate) }) : t("kickerPending")}
          </div>
          <h1>{t("title")}</h1>
        </div>
        <button
          ref={invoker}
          type="button"
          className="btn"
          aria-expanded={formOpen}
          aria-controls={formOpen ? formId : undefined}
          onClick={() => setFormOpen((open) => !open)}
        >
          <svg
            aria-hidden="true"
            focusable="false"
            width="14"
            height="14"
            viewBox="0 0 14 14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          >
            <path d="M7 2v10M2 7h10" />
          </svg>
          {t("recordInvoice")}
        </button>
      </div>
      {formOpen ? <RecordInvoiceForm id={formId} invoker={invoker} onClose={() => setFormOpen(false)} /> : null}
      <QueryBoundary query={statement}>
        {(data) => (
          <>
            <Statement data={data} />
            <BillableLedger ledger={data.ledger} />
            <div className={styles.cols}>
              <div className={styles.colMain}>
                <QueryBoundary query={invoices}>
                  {(list) => (
                    <InvoicesLedger invoices={list.invoices} year={data.month.slice(0, 4)} isAdmin={isAdmin} />
                  )}
                </QueryBoundary>
              </div>
              <ReceiptsTable receipts={data.receipts} businessDate={businessDate} />
            </div>
          </>
        )}
      </QueryBoundary>
    </>
  );
}
