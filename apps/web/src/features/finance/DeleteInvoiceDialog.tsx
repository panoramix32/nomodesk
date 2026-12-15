"use client";
// Deleting a recorded invoice (administrators only: the control is not rendered for anyone else, and the API decides in any
// case). The dialog names the invoice number and the amount it deletes. A delete that got no answer may be repeated: a second
// attempt on a row that is gone answers 404, which is taken as "gone".
import { isApiError } from "@nomodesk/api-client";
import { formatMoney, type Invoice } from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, Dialog } from "@/components/ui";
import { useProblemText } from "@/features/new-client/useProblemText";
import { refreshFinance, useDeleteInvoice } from "./queries";
import styles from "./finance.module.css";

export function DeleteInvoiceDialog({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const t = useTranslations("finance");
  const problems = useProblemText();
  const toast = useToast();
  const queryClient = useQueryClient();
  const remove = useDeleteInvoice();
  const sending = useRef(false);
  const [failure, setFailure] = useState<string | null>(null);

  function confirm() {
    if (sending.current) return;
    sending.current = true;
    setFailure(null);
    remove.mutate(invoice.id, {
      onSuccess: () => {
        toast.show(t("delete.invoiceDone", { number: invoice.externalNumber }));
        onClose();
      },
      onError: (error) => {
        sending.current = false;
        if (isApiError(error) && error.status === 404) {
          void refreshFinance(queryClient);
          onClose();
          return;
        }
        setFailure((isApiError(error) ? problems.ofCode(error.code) : null) ?? t("failure.generic"));
      },
    });
  }

  return (
    <Dialog open onClose={onClose} title={t("delete.invoiceTitle")}>
      <p>{t("delete.invoiceBody", { number: invoice.externalNumber, net: formatMoney(invoice.netCents) })}</p>
      <p className="small muted">{t("delete.invoiceNote")}</p>
      {failure ? (
        <div className={styles.failure} role="alert">
          <p>{failure}</p>
          <div className={styles.failureActions}>
            <Button size="sm" onClick={() => setFailure(null)}>
              {t("failure.dismiss")}
            </Button>
          </div>
        </div>
      ) : null}
      <div className={styles.dialogFoot}>
        <Button size="sm" onClick={onClose}>
          {t("delete.cancel")}
        </Button>
        <Button variant="primary" size="sm" disabled={remove.isPending} onClick={confirm}>
          {failure ? t("failure.retry") : t("delete.confirm")}
        </Button>
      </div>
    </Dialog>
  );
}
