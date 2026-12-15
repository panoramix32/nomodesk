"use client";
// The fields an entry has whether it is new or being corrected: the note, the date, the times, the kind and "billable".
// The draft lives in the form that owns it; this component only draws it, so one keystroke re-renders the form and
// nothing around it.
import { EVENT_KINDS, FIELD_LIMITS } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { forwardRef } from "react";
import { Checkbox, DateInput, Field, Select, TextInput, useFieldControl } from "@/components/ui";
import type { EntryDraft, EntryErrorKey, EntryErrors } from "./form";

export interface EntryFieldsProps {
  draft: EntryDraft;
  errors: EntryErrors;
  onChange: (patch: Partial<EntryDraft>) => void;
  noteRef?: React.Ref<HTMLTextAreaElement>;
  /** The business date is not known: say so and let the user write the date. */
  dateUnknown?: boolean;
  /** A save is on its way: the note cannot be edited (it stays focusable and readable) and the other fields are disabled. */
  frozen?: boolean;
}

/** The note: a textarea that takes its label, description and invalid state from the Field around it. */
const NoteArea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function NoteArea(props, ref) {
    const control = useFieldControl({ id: props.id, describedBy: props["aria-describedby"] });
    const defined = Object.fromEntries(Object.entries(control).filter(([, value]) => value !== undefined));
    return <textarea ref={ref} className="input cf-note" rows={3} {...props} {...defined} />;
  },
);

export function EntryFields({
  draft,
  errors,
  onChange,
  noteRef,
  dateUnknown = false,
  frozen = false,
}: EntryFieldsProps) {
  const t = useTranslations("composer");
  const kinds = useTranslations("timeline.kind");
  const errorText = useTranslations("composer.errors") as unknown as (
    key: EntryErrorKey,
    values?: { max: number },
  ) => string;
  const message = (key: EntryErrorKey | undefined) =>
    key ? errorText(key, { max: FIELD_LIMITS.eventNote }) : undefined;
  // A date field that holds text which is not a date explains itself; only an empty one needs this message.
  const dateError = errors.date && draft.dateText.trim() === "" ? errors.date : undefined;

  return (
    <>
      <Field
        className="cf-notebox"
        label={<span className="sr-only">{t("fields.note")}</span>}
        error={message(errors.note)}
      >
        <NoteArea
          ref={noteRef}
          placeholder={t("fields.notePlaceholder")}
          value={draft.note}
          readOnly={frozen}
          onChange={(event) => onChange({ note: event.target.value })}
        />
      </Field>
      <div className="cf-opts">
        <Field
          className="cf-opt"
          label={t("fields.date")}
          error={message(dateError)}
          {...(dateUnknown ? { hint: t("fields.dateUnknown") } : {})}
        >
          <DateInput
            disabled={frozen}
            value={draft.date}
            onValueChange={(iso, text) => onChange({ date: iso ?? "", dateText: text })}
          />
        </Field>
        <Field className="cf-opt cf-time" label={t("fields.from")} error={message(errors.from)}>
          <TextInput
            disabled={frozen}
            size={5}
            maxLength={5}
            inputMode="numeric"
            autoComplete="off"
            placeholder={t("fields.timePlaceholder")}
            value={draft.from}
            onChange={(event) => onChange({ from: event.target.value })}
          />
        </Field>
        <Field className="cf-opt cf-time" label={t("fields.to")} error={message(errors.to)}>
          <TextInput
            disabled={frozen}
            size={5}
            maxLength={5}
            inputMode="numeric"
            autoComplete="off"
            placeholder={t("fields.timePlaceholder")}
            value={draft.to}
            onChange={(event) => onChange({ to: event.target.value })}
          />
        </Field>
        <Field className="cf-opt" label={t("fields.kind")}>
          <Select
            disabled={frozen}
            value={draft.kind}
            onChange={(event) => onChange({ kind: event.target.value as EntryDraft["kind"] })}
          >
            {EVENT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {kinds(kind)}
              </option>
            ))}
          </Select>
        </Field>
        <Checkbox
          className="cf-billable"
          label={t("fields.billable")}
          disabled={frozen}
          checked={draft.billable}
          onChange={(event) => onChange({ billable: event.target.checked })}
        />
      </div>
    </>
  );
}
