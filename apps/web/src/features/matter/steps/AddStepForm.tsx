"use client";
// The add-step form: a standalone step on the matter (title, owner, date), listed under the standalone steps. A failed
// request stays in the form with a retry and a dismiss.
import { parseDateInput, type MatterPageResponse } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, DateInput, Field, Select, TextInput } from "@/components/ui";
import { usePeopleList } from "@/lib/people";
import { useAddStandaloneStep } from "./mutations";
import { fieldErrorFor, fieldErrorsOf, useProblemText } from "./problemText";
import "./steps.css";

export interface AddStepFormProps {
  page: MatterPageResponse;
  ownerName: (personId: string) => string | undefined;
}

type FormErrors = { title?: string; date?: string };

export function AddStepForm({ page, ownerName }: AddStepFormProps) {
  const t = useTranslations("steps.addStep");
  const problems = useProblemText();
  const toast = useToast();
  const people = usePeopleList();
  const add = useAddStandaloneStep(page.matter.id);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState(page.matter.leadPersonId);
  const [dueOn, setDueOn] = useState<string | null>(null);
  const [dueText, setDueText] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const refocusOpener = useRef(false);
  const titleField = useRef<HTMLInputElement>(null);
  const sending = useRef(false);

  const users = (people.data ?? []).filter((person) => person.kind === "user");
  const options = users.some((person) => person.id === owner)
    ? users.map((person) => ({ id: person.id, name: person.fullName }))
    : [...users.map((person) => ({ id: person.id, name: person.fullName })), { id: owner, name: ownerName(owner) ?? "" }];

  useEffect(() => {
    if (open) titleField.current?.focus();
    else if (refocusOpener.current) {
      refocusOpener.current = false;
      document.querySelector<HTMLElement>("[data-ctl='add-open']")?.focus();
    }
  }, [open]);

  function reset() {
    setTitle("");
    setDueOn(null);
    setDueText("");
    setOwner(page.matter.leadPersonId);
    setErrors({});
    add.reset();
  }

  function close() {
    reset();
    refocusOpener.current = true;
    setOpen(false);
  }

  function submit() {
    if (sending.current) return;
    const next: FormErrors = {};
    if (title.trim() === "") next.title = t("titleRequired");
    const invalidText = dueText.trim() !== "" && parseDateInput(dueText) === null;
    if (invalidText) next.date = t("dateFormat");
    else if (dueOn === null) next.date = t("dateRequired");
    setErrors(next);
    if (next.title) {
      titleField.current?.focus();
      return;
    }
    if (next.date || dueOn === null) return;
    sending.current = true;
    add.mutate(
      { title: title.trim(), ownerPersonId: owner, dueOn, isDeadline: false },
      {
        onSuccess: () => {
          toast.show(t("added"));
          close();
        },
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  }

  if (!open) {
    return (
      <Button size="sm" className="st-open" data-ctl="add-open" aria-expanded={false} onClick={() => setOpen(true)}>
        {t("open")}
      </Button>
    );
  }

  const server = fieldErrorsOf(add.error);
  const serverTitle = fieldErrorFor(server, "title");
  const serverDate = fieldErrorFor(server, "dueOn");
  const titleError = errors.title ?? (serverTitle ? (problems.ofCode(serverTitle.code) ?? t("failed")) : undefined);
  const dateError = errors.date ?? (serverDate ? (problems.ofCode(serverDate.code) ?? t("failed")) : undefined);

  return (
    <form
      className="st-addform"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Field label={t("title")} error={titleError}>
        <TextInput ref={titleField} value={title} onChange={(event) => setTitle(event.target.value)} />
      </Field>
      <Field label={t("owner")}>
        <Select value={owner} onChange={(event) => setOwner(event.target.value)}>
          {options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("date")} error={dateError}>
        <DateInput
          value={dueOn ?? ""}
          onValueChange={(iso, text) => {
            setDueOn(iso);
            setDueText(text);
          }}
        />
      </Field>
      {people.isError ? (
        <div className="mt-fail" role="alert">
          <span>{t("peopleFailed")}</span>
          <Button variant="link" size="sm" disabled={people.isFetching} onClick={() => void people.refetch()}>
            {t("peopleRetry")}
          </Button>
        </div>
      ) : null}
      {add.isError ? (
        <div className="mt-fail" role="alert">
          <span>
            {t("failed")} {problems.ofError(add.error, "")}
          </span>
          <Button variant="link" size="sm" disabled={add.isPending} onClick={submit}>
            {t("retry")}
          </Button>
          <Button variant="link" size="sm" onClick={() => add.reset()}>
            {t("dismiss")}
          </Button>
        </div>
      ) : null}
      <div className="st-addform-actions">
        <Button variant="primary" size="sm" type="submit" aria-busy={add.isPending || undefined}>
          {t("submit")}
        </Button>
        <Button size="sm" onClick={close}>
          {t("cancel")}
        </Button>
      </div>
    </form>
  );
}
