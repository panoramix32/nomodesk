"use client";
// The edit dialog of a matter: title, counterparty, lead, people, Dropbox reference and (admins only) the matter's hourly rate.
// Only what changed is sent. A failure stays in the dialog until the user retries or closes it.
import { parseMoneyInput, type MatterPageResponse, type UpdateMatterRequest } from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, Checkbox, Dialog, Field, Select, TextInput } from "@/components/ui";
import { usePeopleList } from "@/lib/people";
import { matterQueryKey } from "../queries";
import { fieldErrorFor, fieldErrorsOf, useProblemText } from "../steps/problemText";
import { useUpdateMatter } from "./mutations";

export interface EditMatterDialogProps {
  page: MatterPageResponse;
  /** Only an admin sees and sends the rate (SPEC 6.1). */
  isAdmin: boolean;
  onClose: () => void;
}

const centsToText = (cents: number | null): string => (cents === null ? "" : (cents / 100).toFixed(2).replace(".", ","));

export function EditMatterDialog({ page, isAdmin, onClose }: EditMatterDialogProps) {
  const t = useTranslations("matter.editDialog");
  const problems = useProblemText();
  const toast = useToast();
  const people = usePeopleList();
  const update = useUpdateMatter(page.matter.id);
  const queryClient = useQueryClient();
  const { matter } = page;
  // The people as the dialog opened with them: what the user changed is measured against this, not against a later refetch.
  const [initialPeople] = useState(() => page.people.map((person) => person.id));
  const [title, setTitle] = useState(matter.title);
  const [counterparty, setCounterparty] = useState(matter.counterparty ?? "");
  const [lead, setLead] = useState(matter.leadPersonId);
  const [selected, setSelected] = useState<string[]>(initialPeople);
  const [dropbox, setDropbox] = useState(matter.dropboxRef ?? "");
  const [rate, setRate] = useState(centsToText(matter.rateCents));
  const [errors, setErrors] = useState<{ title?: string; rate?: string }>({});
  const sending = useRef(false);

  const known = new Map<string, { id: string; name: string; role: string | null; external: boolean }>();
  for (const person of page.people) {
    known.set(person.id, { id: person.id, name: person.fullName, role: person.roleTitle, external: person.kind === "external" });
  }
  for (const person of people.data ?? []) {
    known.set(person.id, { id: person.id, name: person.fullName, role: person.roleTitle, external: person.kind === "external" });
  }
  const everyone = [...known.values()];
  const leadCandidates = (people.data ?? []).filter((person) => person.kind === "user");
  const leadOptions = leadCandidates.some((person) => person.id === lead)
    ? leadCandidates.map((person) => ({ id: person.id, name: person.fullName }))
    : [...leadCandidates.map((person) => ({ id: person.id, name: person.fullName })), { id: lead, name: known.get(lead)?.name ?? "" }];
  const withLead = selected.includes(lead) ? selected : [...selected, lead];

  const server = fieldErrorsOf(update.error);
  const serverMessage = (path: string): string | undefined => {
    const entry = fieldErrorFor(server, path);
    return entry ? (problems.ofCode(entry.code) ?? t("failed")) : undefined;
  };
  const mapped = ["title", "counterparty", "dropboxRef", "leadPersonId", "peopleIds", "rateCents"].some((path) => fieldErrorFor(server, path));

  function bodyOfChanges(): UpdateMatterRequest | null {
    const body: UpdateMatterRequest = {};
    if (title.trim() !== matter.title) body.title = title.trim();
    if (counterparty.trim() !== (matter.counterparty ?? "")) body.counterparty = counterparty.trim() === "" ? null : counterparty.trim();
    if (lead !== matter.leadPersonId) body.leadPersonId = lead;
    // The people are sent only when the user changed them, as the freshest page knows them plus the user's additions and
    // removals: a colleague's concurrent change to the people is not overwritten by the snapshot the dialog opened with.
    const fresh = queryClient.getQueryData<MatterPageResponse>(matterQueryKey(matter.id)) ?? page;
    const freshPeople = fresh.people.map((person) => person.id);
    const added = selected.filter((id) => !initialPeople.includes(id));
    const dropped = initialPeople.filter((id) => !selected.includes(id));
    const leadMissing = lead !== matter.leadPersonId && !freshPeople.includes(lead);
    if (added.length > 0 || dropped.length > 0 || leadMissing) {
      body.peopleIds = [...new Set([...freshPeople.filter((id) => !dropped.includes(id)), ...added, lead])];
    }
    if (dropbox.trim() !== (matter.dropboxRef ?? "")) body.dropboxRef = dropbox.trim() === "" ? null : dropbox.trim();
    if (isAdmin && rate.trim() !== centsToText(matter.rateCents)) {
      body.rateCents = rate.trim() === "" ? null : parseMoneyInput(rate);
    }
    return Object.keys(body).length > 0 ? body : null;
  }

  function submit() {
    if (sending.current) return;
    const next: { title?: string; rate?: string } = {};
    if (title.trim() === "") next.title = t("titleRequired");
    if (isAdmin && rate.trim() !== "" && parseMoneyInput(rate) === null) next.rate = t("rateInvalid");
    setErrors(next);
    if (next.title || next.rate) return;
    const body = bodyOfChanges();
    if (body === null) {
      onClose();
      return;
    }
    sending.current = true;
    update.mutate(body, {
      onSuccess: () => {
        toast.show(t("saved"));
        onClose();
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
      title={t("title")}
      footer={
        <>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button variant="primary" aria-busy={update.isPending || undefined} onClick={submit}>
            {t("save")}
          </Button>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field label={t("titleField")} error={errors.title ?? serverMessage("title")}>
          <TextInput value={title} onChange={(event) => setTitle(event.target.value)} />
        </Field>
        <Field label={t("counterparty")} optional error={serverMessage("counterparty")}>
          <TextInput value={counterparty} onChange={(event) => setCounterparty(event.target.value)} />
        </Field>
        <Field label={t("lead")} error={serverMessage("leadPersonId")}>
          <Select value={lead} onChange={(event) => setLead(event.target.value)}>
            {leadOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </Select>
        </Field>
        <fieldset className="mt-peoplefs">
          <legend className="field-label">{t("people")}</legend>
          <p className="field-hint">{t("peopleHint")}</p>
          {people.isError ? (
            <div className="mt-fail" role="alert">
              <span>{t("peopleFailed")}</span>
              <Button variant="link" size="sm" disabled={people.isFetching} onClick={() => void people.refetch()}>
                {t("peopleRetry")}
              </Button>
            </div>
          ) : null}
          <ul className="mt-peoplelist">
            {everyone.map((person) => {
              const isLead = person.id === lead;
              return (
                <li key={person.id}>
                  <Checkbox
                    checked={withLead.includes(person.id)}
                    disabled={isLead}
                    label={
                      <>
                        {person.name}
                        <small className="muted">
                          {" "}
                          {[person.role, person.external ? t("external") : null].filter(Boolean).join(" · ")}
                        </small>
                      </>
                    }
                    onChange={(event) =>
                      setSelected((current) =>
                        event.target.checked ? [...current, person.id] : current.filter((id) => id !== person.id),
                      )
                    }
                  />
                </li>
              );
            })}
          </ul>
          {serverMessage("peopleIds") ? <div className="field-error">{serverMessage("peopleIds")}</div> : null}
        </fieldset>
        <Field label={t("dropbox")} optional hint={t("dropboxHint")} error={serverMessage("dropboxRef")}>
          <TextInput value={dropbox} onChange={(event) => setDropbox(event.target.value)} />
        </Field>
        {isAdmin ? (
          <Field label={t("rate")} optional hint={t("rateHint")} error={errors.rate ?? serverMessage("rateCents")}>
            <TextInput inputMode="decimal" value={rate} onChange={(event) => setRate(event.target.value)} />
          </Field>
        ) : null}
        {update.isError && !mapped ? (
          <div className="mt-fail" role="alert">
            <span>
              {t("failed")} {problems.ofError(update.error, "")}
            </span>
            <Button variant="link" size="sm" disabled={update.isPending} onClick={submit}>
              {t("retry")}
            </Button>
            <Button variant="link" size="sm" onClick={() => update.reset()}>
              {t("dismiss")}
            </Button>
          </div>
        ) : null}
      </form>
    </Dialog>
  );
}
