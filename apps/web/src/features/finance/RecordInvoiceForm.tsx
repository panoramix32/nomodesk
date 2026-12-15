"use client";
// The form that records an invoice (S-WEB-15b). The invoice is issued in the accounting program; this screen only records
// its number, date and net amount. Rules it keeps:
//  - what was typed stays in the fields on every failure, until the person changes it;
//  - the net amount is read as text into integer cents (money.ts) and the gross shown below is the shared `grossCents`;
//  - one press sends one request, and a write that got no answer is checked, not repeated (useGuardedWrite).
import { FIELD_LIMITS, formatMoney, type Invoice, type RecordInvoiceRequest } from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, DateInput, Field, Select, TextInput } from "@/components/ui";
import { useClientList } from "@/features/new-matter/queries";
import { DEFAULT_VAT_PERCENT, FAULT_KEY, grossPreview, parseAmount } from "./money";
import { INVOICE_PATHS, type FieldKey } from "./problems";
import { readInvoicesAgain, useBusinessDate, useRecordInvoice } from "./queries";
import { useFieldText } from "./useFieldText";
import { useGuardedWrite } from "./useGuardedWrite";
import { WriteFailure } from "./WriteFailure";
import styles from "./finance.module.css";

type Errors = Partial<Record<FieldKey, string>>;

export interface RecordInvoiceFormProps {
  id: string;
  onClose: () => void;
  /** The button that opened the form: it gets the focus back when the form closes. */
  invoker: RefObject<HTMLButtonElement | null>;
}

export function RecordInvoiceForm({ id, onClose, invoker }: RecordInvoiceFormProps) {
  const t = useTranslations("finance");
  const fieldText = useFieldText();
  const toast = useToast();
  const queryClient = useQueryClient();
  const clients = useClientList();
  const businessDate = useBusinessDate();
  const record = useRecordInvoice();

  const [clientId, setClientId] = useState("");
  const [number, setNumber] = useState("");
  // The date starts as the business date once it is known (never the browser clock) and follows the person's typing after.
  const [typedDate, setTypedDate] = useState<{ iso: string | null } | null>(null);
  const [net, setNet] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const clientRef = useRef<HTMLSelectElement>(null);
  const numberRef = useRef<HTMLInputElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const netRef = useRef<HTMLInputElement>(null);
  const dateIso = typedDate ? typedDate.iso : (businessDate.data?.businessDate ?? null);

  useEffect(() => {
    clientRef.current?.focus();
  }, []);

  function close() {
    onClose();
    invoker.current?.focus();
  }

  function clearError(field: FieldKey) {
    setErrors((current) => (current[field] === undefined ? current : { ...current, [field]: undefined }));
  }

  function showErrors(next: Errors) {
    setErrors(next);
    const first = (["client", "number", "date", "net"] as const).find((field) => next[field] !== undefined);
    const target = first === "client" ? clientRef : first === "number" ? numberRef : first === "date" ? dateRef : first === "net" ? netRef : null;
    target?.current?.focus();
  }

  const write = useGuardedWrite<RecordInvoiceRequest, Invoice, undefined>({
    send: (body) => record.mutateAsync(body),
    verify: async (body) => {
      const invoices = await readInvoicesAgain(queryClient);
      return invoices.some((invoice) => invoice.externalNumber === body.externalNumber && invoice.clientId === body.clientId);
    },
    paths: INVOICE_PATHS,
    onSuccess: (invoice) => {
      toast.show(t("form.saved", { number: invoice.externalNumber }));
      close();
    },
    onFields: (codes) => showErrors(Object.fromEntries(Object.entries(codes).map(([field, code]) => [field, fieldText(code)])) as Errors),
  });

  function submit() {
    if (write.pending || write.blocked) return;
    const next: Errors = {};
    const trimmed = number.trim();
    if (clientId === "") next.client = t("errors.clientRequired");
    if (trimmed === "") next.number = t("errors.numberRequired");
    else if ([...trimmed].length > FIELD_LIMITS.invoiceNumber) next.number = t("errors.numberTooLong", { max: FIELD_LIMITS.invoiceNumber });
    if (dateIso === null) next.date = t("errors.dateInvalid");
    const amount = parseAmount(net);
    if (!amount.ok) next.net = t(`errors.${FAULT_KEY[amount.fault]}`);
    if (Object.values(next).some(Boolean) || !amount.ok || dateIso === null) {
      showErrors(next);
      return;
    }
    setErrors({});
    void write.run({ clientId, externalNumber: trimmed, issuedOn: dateIso, netCents: amount.cents }, undefined);
  }

  const parsedNet = parseAmount(net);
  const gross = parsedNet.ok ? grossPreview(parsedNet.cents) : null;

  return (
    <form
      id={id}
      className={`composer ${styles.invoiceForm}`}
      noValidate
      aria-label={t("recordInvoice")}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {clients.isError ? (
        <div className={styles.failure} role="alert">
          <p>{t("form.clientsFailed")}</p>
          <div className={styles.failureActions}>
            <Button variant="primary" size="sm" disabled={clients.isFetching} onClick={() => void clients.refetch()}>
              {t("failure.retry")}
            </Button>
          </div>
        </div>
      ) : null}
      <div className={styles.formFields}>
        <Field label={t("form.client")} required error={errors.client}>
          <Select
            ref={clientRef}
            value={clientId}
            onChange={(event) => {
              setClientId(event.target.value);
              clearError("client");
            }}
          >
            <option value="">{t("form.clientPlaceholder")}</option>
            {clients.data?.clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.shortName ?? client.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("form.number")} required error={errors.number}>
          <TextInput
            ref={numberRef}
            value={number}
            size={10}
            autoComplete="off"
            placeholder={t("form.numberPlaceholder")}
            onChange={(event) => {
              setNumber(event.target.value);
              clearError("number");
            }}
          />
        </Field>
        <Field label={t("form.date")} required error={errors.date}>
          <DateInput
            ref={dateRef}
            value={dateIso ?? ""}
            onValueChange={(iso) => {
              setTypedDate({ iso });
              clearError("date");
            }}
          />
        </Field>
        <Field
          label={t("form.net")}
          required
          error={errors.net}
          hint={
            parsedNet.ok ? (
              <>
                {/* What the text was read as, so a misread separator (1.500 is 1.500,00 euros) is caught before saving. */}
                <span className={styles.echo}>{t("form.parsed", { amount: formatMoney(parsedNet.cents) })}</span>
                {gross !== null ? (
                  <span className={styles.echo}>{t("form.gross", { rate: String(DEFAULT_VAT_PERCENT), amount: formatMoney(gross) })}</span>
                ) : null}
              </>
            ) : (
              t("form.netHint")
            )
          }
        >
          <TextInput
            ref={netRef}
            value={net}
            size={11}
            inputMode="decimal"
            autoComplete="off"
            placeholder={t("form.netPlaceholder")}
            onChange={(event) => {
              setNet(event.target.value);
              clearError("net");
            }}
          />
        </Field>
      </div>
      <WriteFailure
        state={write.state}
        found={t("failure.invoiceFound", { number: number.trim() })}
        absent={t("failure.invoiceAbsent", { number: number.trim() })}
        onRetry={submit}
        onRecheck={() => void write.recheck()}
        onDismiss={write.dismiss}
        onClose={close}
      />
      <div className={styles.formFoot}>
        <span className={`small muted ${styles.assurance}`}>{t("form.issuedElsewhere")}</span>
        <span className={styles.formButtons}>
          <Button size="sm" onClick={close}>
            {t("form.cancel")}
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={write.pending || write.blocked} aria-busy={write.pending || undefined}>
            {t("form.submit")}
          </Button>
        </span>
      </div>
    </form>
  );
}
