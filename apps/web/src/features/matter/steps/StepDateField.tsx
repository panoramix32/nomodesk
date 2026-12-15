"use client";
import { formatDate, parseDateInput } from "@nomodesk/shared";
import { useId, useState, type ChangeEvent } from "react";
import { cx } from "@/components/ui";

export interface StepDateFieldProps {
  /** The committed date as `YYYY-MM-DD`, or null for none. */
  value: string | null;
  /** The accessible name of the field. */
  label: string;
  /** The sentence shown when the text is not a real date. */
  invalidMessage: string;
  onCommit: (iso: string | null) => void;
  className?: string;
}

/**
 * A date typed the Greek way (`dd/mm/yyyy`). The date is committed when the field loses focus: a real date is kept, an
 * empty field clears the date, and text that is not a date shows the message and puts the previous date back. A date that
 * changes from outside (a step moved to another place) replaces the text.
 */
export function StepDateField({ value, label, invalidMessage, onCommit, className }: StepDateFieldProps) {
  const messageId = useId();
  const [text, setText] = useState(value ? formatDate(value) : "");
  const [seen, setSeen] = useState(value);
  const [invalid, setInvalid] = useState(false);

  if (value !== seen) {
    setSeen(value);
    setText(value ? formatDate(value) : "");
    setInvalid(false);
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    setText(event.target.value);
    setInvalid(false);
  }

  function handleBlur() {
    const trimmed = text.trim();
    if (trimmed === "") {
      if (value !== null) onCommit(null);
      setText("");
      return;
    }
    const iso = parseDateInput(trimmed);
    if (iso === null) {
      setInvalid(true);
      setText(value ? formatDate(value) : "");
      return;
    }
    setText(formatDate(iso));
    if (iso !== value) onCommit(iso);
  }

  return (
    <span className={cx("st-datewrap", className)}>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
        size={10}
        className="input st-date"
        aria-label={label}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={invalid ? messageId : undefined}
        value={text}
        onChange={handleChange}
        onBlur={handleBlur}
      />
      {invalid ? (
        <span id={messageId} className="field-error st-dateerr" role="alert">
          {invalidMessage}
        </span>
      ) : null}
    </span>
  );
}
