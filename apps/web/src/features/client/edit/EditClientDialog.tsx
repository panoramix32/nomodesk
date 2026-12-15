"use client";
// The edit dialog of a client ("Επεξεργασία στοιχείων"): the same fields as the new-client form. Only what changed is sent,
// an emptied optional field is cleared with null. A failure stays in the dialog, with every field as typed, until the person
// retries or dismisses it (an edit is safe to repeat).
import { isApiError } from "@nomodesk/api-client";
import type { Client, ClientType } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, Dialog } from "@/components/ui";
import { ClientFields, NEW_CLIENT_TYPES } from "@/features/new-client/ClientFields";
import { invalidFields, toUpdateBody, valuesOf, type ClientFormValues, type TextField } from "@/features/new-client/form";
import { useUpdateClient } from "@/features/new-client/mutations";
import { classifyWriteError } from "@/features/new-client/problem";
import { useProblemText } from "@/features/new-client/useProblemText";

export interface EditClientDialogProps {
  client: Client;
  onClose: () => void;
}

type Errors = Partial<Record<TextField, string>>;

export function EditClientDialog({ client, onClose }: EditClientDialogProps) {
  const t = useTranslations("newClient");
  const problems = useProblemText();
  const toast = useToast();
  const update = useUpdateClient(client.id);
  const [values, setValues] = useState<ClientFormValues>(() => valuesOf(client));
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<{ message: string; requestId: string } | null>(null);
  const fields = useRef<Partial<Record<TextField, HTMLInputElement | null>>>({});
  const sending = useRef(false);
  // A client written as several persons keeps that type; the form offers it only to a client that has it.
  const types: readonly ClientType[] =
    client.type === "natural_joint" ? ["natural", "natural_joint", "legal", "foreign_legal"] : NEW_CLIENT_TYPES;

  const fieldRef = (field: TextField) => (element: HTMLInputElement | null) => {
    fields.current[field] = element;
  };

  function showFields(invalid: TextField[]) {
    setErrors(Object.fromEntries(invalid.map((field) => [field, t(`errors.${field}`)])));
    fields.current[invalid[0] as TextField]?.focus();
  }

  function change(patch: Partial<ClientFormValues>) {
    setValues((current) => ({ ...current, ...patch }));
    const touched = (Object.keys(patch) as Array<keyof ClientFormValues>).filter((key): key is TextField => key !== "type");
    if (touched.length > 0) setErrors((current) => ({ ...current, ...Object.fromEntries(touched.map((field) => [field, undefined])) }));
  }

  function submit() {
    if (sending.current) return;
    setFailure(null);
    const invalid = invalidFields(values);
    if (invalid.length > 0) {
      showFields(invalid);
      return;
    }
    setErrors({});
    const body = toUpdateBody(values, client);
    if (body === null) {
      onClose();
      return;
    }
    sending.current = true;
    update.mutate(body, {
      onSuccess: () => {
        toast.show(t("edit.saved"));
        onClose();
      },
      onError: (error) => {
        const outcome = classifyWriteError(error);
        if (outcome.kind === "fields") {
          showFields(outcome.fields);
          return;
        }
        setFailure({
          message: isApiError(error) ? (problems.ofCode(error.code) ?? "") : "",
          requestId: isApiError(error) ? error.requestId : "",
        });
      },
      onSettled: () => {
        sending.current = false;
      },
    });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("edit.title")}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <ClientFields values={values} errors={errors} onChange={change} fieldRef={fieldRef} types={types} />
        {failure ? (
          <div className="nc-fail" role="alert">
            <p>
              <strong>{t("edit.failed")}</strong> {failure.message}
              {failure.requestId ? <> {t("failure.requestId", { id: failure.requestId })}</> : null}
            </p>
            <div className="nc-fail-actions">
              <Button size="sm" onClick={submit}>
                {t("edit.retry")}
              </Button>
              <Button variant="link" size="sm" onClick={() => setFailure(null)}>
                {t("edit.dismiss")}
              </Button>
            </div>
          </div>
        ) : null}
        {/* Inside the form, so that Enter in a field presses the save button. */}
        <div className="dialog-foot">
          <Button onClick={onClose}>{t("edit.cancel")}</Button>
          <Button variant="primary" type="submit" aria-busy={update.isPending || undefined}>
            {t("edit.save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
