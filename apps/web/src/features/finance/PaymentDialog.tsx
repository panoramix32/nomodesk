"use client";
// Record a receipt on an invoice row: the amount (with VAT, at most the open balance) and the date of the receipt. For an
// administrator the dialog also lists the recorded receipts of the invoice, each with its own confirmed delete. Same rules as
// the invoice form: typed text stays, one press sends one request, a write without an answer is checked and not repeated.
import { isApiError } from "@nomodesk/api-client";
import { PROBLEM_CODES, formatDate, formatMoney, type Invoice, type RecordPaymentRequest } from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, DateInput, Dialog, Field, TextInput } from "@/components/ui";
import { useProblemText } from "@/features/new-client/useProblemText";
import { FAULT_KEY, centsToInput, parseAmount } from "./money";
import { PAYMENT_PATHS, type FieldKey } from "./problems";
import { readInvoicesAgain, refreshFinance, useBusinessDate, useDeletePayment, useRecordPayment } from "./queries";
import { useFieldText } from "./useFieldText";
import { useGuardedWrite } from "./useGuardedWrite";
import { WriteFailure } from "./WriteFailure";
import styles from "./finance.module.css";

type Errors = Partial<Record<FieldKey, string>>;

const sameReceipt = (invoice: Invoice, receivedOn: string, amountCents: number): number =>
  invoice.payments.filter((payment) => payment.receivedOn === receivedOn && payment.amountCents === amountCents).length;

export interface PaymentDialogProps {
  invoice: Invoice;
  isAdmin: boolean;
  onClose: () => void;
}

export function PaymentDialog({ invoice, isAdmin, onClose }: PaymentDialogProps) {
  const t = useTranslations("finance");
  const open = invoice.grossCents - invoice.paidCents;
  return (
    <Dialog open onClose={onClose} title={t("payment.title", { number: invoice.externalNumber })}>
      <p className={`small muted ${styles.dialogSummary}`}>
        {t("payment.summary", {
          client: invoice.clientShortName ?? invoice.clientName,
          gross: formatMoney(invoice.grossCents),
          paid: formatMoney(invoice.paidCents),
          open: formatMoney(open),
        })}
      </p>
      <PaymentForm invoice={invoice} open={open} onClose={onClose} />
      {isAdmin ? <PaymentList invoice={invoice} /> : null}
    </Dialog>
  );
}

/**
 * The form stays mounted when a receipt settles the invoice (the open balance drops to zero), so the outcome of a write
 * that got no answer survives the refresh that follows it.
 */
function PaymentForm({ invoice, open, onClose }: { invoice: Invoice; open: number; onClose: () => void }) {
  const t = useTranslations("finance");
  const fieldText = useFieldText();
  const toast = useToast();
  const queryClient = useQueryClient();
  const businessDate = useBusinessDate();
  const problems = useProblemText();
  const record = useRecordPayment(invoice.id);
  const [amount, setAmount] = useState(() => centsToInput(open));
  const [typedDate, setTypedDate] = useState<{ iso: string | null } | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  // The new open balance (cents) the amount field took after a refusal; the one-line note below the fields names it.
  const [replacedBy, setReplacedBy] = useState<number | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const notice = useRef<HTMLDivElement>(null);
  const dateIso = typedDate ? typedDate.iso : (businessDate.data?.businessDate ?? null);

  function showErrors(next: Errors) {
    setErrors(next);
    if (next.amount !== undefined) amountRef.current?.focus();
    else if (next.date !== undefined) dateRef.current?.focus();
  }

  // A refusal for the balance means a colleague recorded a receipt meanwhile: read the invoices again. The list on screen
  // follows; if something is still open the amount field takes the new balance, and if nothing is the dialog says so below.
  async function resyncBalance() {
    try {
      const current = (await readInvoicesAgain(queryClient)).find((candidate) => candidate.id === invoice.id);
      const left = current ? current.grossCents - current.paidCents : 0;
      // Only a balance that moved replaces what was typed: an amount above an unchanged balance stays for the person to correct.
      if (left > 0 && left !== open) {
        setAmount(centsToInput(left));
        // The refusal ("exceeds the balance") described the typed amount, which is gone: it would now contradict the field.
        setErrors((currentErrors) => ({ ...currentErrors, amount: undefined }));
        setReplacedBy(left);
      }
    } catch {
      // The refusal stays on screen; the figures read again with the next refresh.
    }
  }

  const write = useGuardedWrite<RecordPaymentRequest, Invoice, number>({
    send: (body) => record.mutateAsync(body),
    verify: async (body, before) => {
      const invoices = await readInvoicesAgain(queryClient);
      const current = invoices.find((candidate) => candidate.id === invoice.id);
      return current !== undefined && sameReceipt(current, body.receivedOn, body.amountCents) > before;
    },
    paths: PAYMENT_PATHS,
    onSuccess: (updated, body) => {
      toast.show(t("payment.saved", { amount: formatMoney(body.amountCents), number: updated.externalNumber }));
      onClose();
    },
    onFields: (codes) => {
      showErrors(Object.fromEntries(Object.entries(codes).map(([field, code]) => [field, fieldText(code)])) as Errors);
      if (Object.values(codes).includes(PROBLEM_CODES.paymentExceedsBalance)) void resyncBalance();
    },
  });

  // With nothing open the form is gone, so its field error would land nowhere: the dialog states the refusal itself, with a
  // button to close it and no retry, which could only fail again. Focus goes to that notice when it appears.
  // Whatever the refusal says, the notice starts with the fact the person needs: the receipt was not recorded.
  const refusalText =
    errors.amount ??
    errors.date ??
    (write.state?.kind === "refused"
      ? ((isApiError(write.state.error) ? problems.ofCode(write.state.error.code) : null) ?? t("failure.generic"))
      : null);
  const settledNotice =
    open > 0
      ? null
      : refusalText !== null
        ? `${t("payment.notRecorded")} ${refusalText}`
        : write.state?.kind === "absent"
          ? t("payment.notRecorded")
          : null;
  useEffect(() => {
    if (settledNotice !== null) notice.current?.focus();
  }, [settledNotice]);

  function submit() {
    if (write.pending || write.blocked) return;
    const next: Errors = {};
    const parsed = parseAmount(amount);
    if (!parsed.ok) next.amount = t(`errors.${FAULT_KEY[parsed.fault]}`);
    if (dateIso === null) next.date = t("errors.dateInvalid");
    if (!parsed.ok || dateIso === null) {
      showErrors(next);
      return;
    }
    setErrors({});
    setReplacedBy(null);
    void write.run(
      { receivedOn: dateIso, amountCents: parsed.cents },
      // Receipts like this one before the write: a receipt found after a lost answer must raise this count.
      sameReceipt(invoice, dateIso, parsed.cents),
    );
  }

  const receiptText = (): { amount: string; date: string } => {
    const parsed = parseAmount(amount);
    return { amount: parsed.ok ? formatMoney(parsed.cents) : amount.trim(), date: dateIso ? formatDate(dateIso) : "" };
  };

  const failure = (
    <WriteFailure
      state={write.state}
      found={t("failure.paymentFound", receiptText())}
      absent={t("failure.paymentAbsent", receiptText())}
      onRetry={submit}
      onRecheck={() => void write.recheck()}
      onDismiss={write.dismiss}
      onClose={onClose}
    />
  );
  const parsedAmount = parseAmount(amount);

  if (open <= 0) {
    return (
      <>
        <p className={styles.settled}>{t("payment.settled")}</p>
        {settledNotice !== null ? (
          <>
            <div ref={notice} tabIndex={-1} className={styles.failure} role="alert">
              <p>{settledNotice}</p>
            </div>
          </>
        ) : (
          failure
        )}
      </>
    );
  }

  return (
    <form
      noValidate
      aria-label={t("payment.button")}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className={styles.formFields}>
        <Field label={t("payment.amount")} required error={errors.amount} 
          hint={
            <>
              {parsedAmount.ok ? <span className={styles.echo}>{t("form.parsed", { amount: formatMoney(parsedAmount.cents) })}</span> : null}
              <span className={styles.echo}>{t("payment.amountHint", { open: formatMoney(open) })}</span>
            </>
          }
        >
          <TextInput
            ref={amountRef}
            value={amount}
            size={11}
            inputMode="decimal"
            autoComplete="off"
            onChange={(event) => {
              setAmount(event.target.value);
              setErrors((current) => ({ ...current, amount: undefined }));
            }}
          />
        </Field>
        <Field label={t("payment.date")} required error={errors.date}>
          <DateInput
            ref={dateRef}
            value={dateIso ?? ""}
            onValueChange={(iso) => {
              setTypedDate({ iso });
              setErrors((current) => ({ ...current, date: undefined }));
            }}
          />
        </Field>
      </div>
      <p className={replacedBy !== null ? styles.balanceNote : "small muted"} role="status" aria-live="polite">
        {replacedBy !== null ? t("payment.balanceChanged", { open: formatMoney(replacedBy) }) : null}
      </p>
      {failure}
      <div className={styles.dialogFoot}>
        <Button size="sm" onClick={onClose}>
          {t("payment.cancel")}
        </Button>
        <Button type="submit" variant="primary" size="sm" disabled={write.pending || write.blocked} aria-busy={write.pending || undefined}>
          {t("payment.submit")}
        </Button>
      </div>
    </form>
  );
}

/** The receipts of one invoice with a confirmed delete each (administrators only; the API decides in any case). */
function PaymentList({ invoice }: { invoice: Invoice }) {
  const t = useTranslations("finance");
  const problems = useProblemText();
  const toast = useToast();
  const queryClient = useQueryClient();
  const remove = useDeletePayment();
  const sending = useRef(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ message: string; retry: () => void } | null>(null);

  function confirm(paymentId: string, amountCents: number) {
    if (sending.current) return;
    sending.current = true;
    setFailure(null);
    remove.mutate(paymentId, {
      onSuccess: () => {
        sending.current = false;
        setConfirming(null);
        toast.show(t("delete.paymentDone", { amount: formatMoney(amountCents), number: invoice.externalNumber }));
      },
      onError: (error) => {
        sending.current = false;
        if (isApiError(error) && error.status === 404) {
          // Already gone (another session, or an earlier answer that was lost): read the figures again.
          setConfirming(null);
          void refreshFinance(queryClient);
          return;
        }
        setFailure({
          message: (isApiError(error) ? problems.ofCode(error.code) : null) ?? t("failure.generic"),
          retry: () => confirm(paymentId, amountCents),
        });
      },
    });
  }

  return (
    <section className={styles.payments} aria-labelledby={`pay-${invoice.id}`}>
      <h3 id={`pay-${invoice.id}`}>{t("payment.listHeading")}</h3>
      {invoice.payments.length === 0 ? (
        <p className="small muted">{t("payment.listNone")}</p>
      ) : (
        <ul>
          {invoice.payments.map((payment) => {
            const amountText = formatMoney(payment.amountCents);
            return (
              <li key={payment.id}>
                <span className="num">
                  {formatDate(payment.receivedOn)} · {amountText}
                </span>
                {confirming === payment.id ? (
                  <span className={styles.inlineConfirm}>
                    <span>{t("delete.paymentBody", { amount: amountText, date: formatDate(payment.receivedOn), number: invoice.externalNumber })}</span>
                    <Button size="sm" variant="primary" disabled={remove.isPending} onClick={() => confirm(payment.id, payment.amountCents)}>
                      {t("delete.confirm")}
                    </Button>
                    <Button size="sm" onClick={() => setConfirming(null)}>
                      {t("delete.cancel")}
                    </Button>
                  </span>
                ) : (
                  <Button
                    size="sm"
                    aria-label={`${t("delete.button")}: ${amountText} ${formatDate(payment.receivedOn)}`}
                    onClick={() => setConfirming(payment.id)}
                  >
                    {t("delete.button")}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {failure ? (
        <div className={styles.failure} role="alert">
          <p>{failure.message}</p>
          <div className={styles.failureActions}>
            <Button variant="primary" size="sm" onClick={failure.retry}>
              {t("failure.retry")}
            </Button>
            <Button size="sm" onClick={() => setFailure(null)}>
              {t("failure.dismiss")}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

