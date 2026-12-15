"use client";
// The named dates section of the sidebar: the named dates of the template a matter was opened from. Steps that hang on a date are computed by
// the server when the dates are saved; the page then says which steps moved (the notice stays until it is dismissed).
import { formatDate, type MatterPageResponse } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { Button, DateInput, Field } from "@/components/ui";
import { fieldErrorFor, fieldErrorsOf, useProblemText } from "../steps/problemText";
import { changedStepDates, useSetAnchorDates } from "./mutations";

export interface NamedDatesProps {
  page: MatterPageResponse;
}

type Values = Record<string, string | null>;

const signatureOf = (page: MatterPageResponse): string => JSON.stringify(page.anchorDates);
const valuesOf = (page: MatterPageResponse): Values =>
  Object.fromEntries(page.anchorDates.map((anchor) => [anchor.label, anchor.valueOn]));

export function NamedDates({ page }: NamedDatesProps) {
  const t = useTranslations("matter.anchors");
  const problems = useProblemText();
  const headingId = useId();
  const save = useSetAnchorDates(page.matter.id);
  const readOnly = page.matter.status === "archived";
  const [values, setValues] = useState<Values>(() => valuesOf(page));
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set());
  const [seen, setSeen] = useState(() => signatureOf(page));
  const sending = useRef(false);

  // What the server holds changed (a save, or somebody else): the fields show it.
  if (signatureOf(page) !== seen) {
    setSeen(signatureOf(page));
    setValues(valuesOf(page));
    setInvalid(new Set());
  }

  if (page.anchorDates.length === 0) return null;

  const saved = valuesOf(page);
  const changed = page.anchorDates.filter((anchor) => (values[anchor.label] ?? null) !== (saved[anchor.label] ?? null));
  const serverErrors = fieldErrorsOf(save.error);
  const result = save.data ? changedStepDates(save.data.before, save.data.after) : null;

  function submit() {
    if (sending.current || changed.length === 0 || invalid.size > 0) return;
    sending.current = true;
    save.mutate(
      { anchorDates: Object.fromEntries(changed.map((anchor) => [anchor.label, values[anchor.label] ?? null])) },
      {
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  }

  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId}>{t("title")}</h2>
      {readOnly ? (
        <dl className="mt-anchors">
          {page.anchorDates.map((anchor) => (
            <div key={anchor.label}>
              <dt className="small muted">{anchor.label}</dt>
              <dd className="num">{anchor.valueOn ? formatDate(anchor.valueOn) : t("empty")}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <p className="small muted">{t("hint")}</p>
          {page.anchorDates.map((anchor) => {
            const entry = fieldErrorFor(serverErrors, `anchorDates.${anchor.label}`);
            const message = invalid.has(anchor.label)
              ? t("dateFormat")
              : entry
                ? (problems.ofCode(entry.code) ?? t("failed"))
                : undefined;
            return (
              <Field key={anchor.label} label={anchor.label} error={message}>
                <DateInput
                  value={values[anchor.label] ?? ""}
                  onValueChange={(iso, text) => {
                    setValues((current) => ({ ...current, [anchor.label]: iso }));
                    setInvalid((current) => {
                      const next = new Set(current);
                      if (text.trim() !== "" && iso === null) next.add(anchor.label);
                      else next.delete(anchor.label);
                      return next;
                    });
                  }}
                />
              </Field>
            );
          })}
          <Button
            variant="primary"
            size="sm"
            type="submit"
            disabled={changed.length === 0 || invalid.size > 0}
            aria-busy={save.isPending || undefined}
          >
            {t("save")}
          </Button>
        </form>
      )}
      {save.isError ? (
        <div className="mt-fail" role="alert">
          <span>
            {t("failed")} {problems.ofError(save.error, "")}
          </span>
          <Button variant="link" size="sm" disabled={save.isPending} onClick={submit}>
            {t("retry")}
          </Button>
          <Button variant="link" size="sm" onClick={() => save.reset()}>
            {t("dismiss")}
          </Button>
        </div>
      ) : null}
      {result ? (
        <div className="mt-anchorresult" role="status">
          {result.length === 0 ? (
            <p className="small">{t("result.unchanged")}</p>
          ) : (
            <>
              <p className="small">{t("result.changed")}</p>
              <ul className="small">
                {result.map((entry) => (
                  <li key={entry.id}>
                    {t("result.step", {
                      title: entry.title,
                      from: entry.from ? formatDate(entry.from) : t("result.none"),
                      to: entry.to ? formatDate(entry.to) : t("result.none"),
                    })}
                  </li>
                ))}
              </ul>
            </>
          )}
          <Button variant="link" size="sm" onClick={() => save.reset()}>
            {t("dismiss")}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
