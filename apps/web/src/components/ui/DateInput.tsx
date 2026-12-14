"use client";
import { formatDate, parseDateInput } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { forwardRef, useState, type ChangeEvent, type InputHTMLAttributes } from "react";
import { cx } from "./cx";
import { useFieldControl } from "./Field";
import { definedOnly } from "./TextInput";

export interface DateInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "defaultValue" | "onChange" | "type"
> {
  /** The date as `YYYY-MM-DD`, or "" for none. The input shows it as `dd/mm/yyyy`. */
  value: string;
  /** Called while typing with the parsed ISO date, or null when the text is empty or not a real date. */
  onValueChange: (iso: string | null, text: string) => void;
}

/**
 * A date typed the Greek way (`dd/mm/yyyy`; `d/m/yyyy`, `.` and `-` work too). The value outside is an ISO date, so
 * forms and the API never see the display format. Text that is not a real date marks the field invalid on blur.
 */
export const DateInput = forwardRef<HTMLInputElement, DateInputProps>(function DateInput(
  { value, onValueChange, id, className, placeholder, onBlur, "aria-describedby": describedBy, ...rest },
  ref,
) {
  const t = useTranslations("common");
  const control = useFieldControl({ id, describedBy });
  const [text, setText] = useState(value ? formatDate(value) : "");
  const [touched, setTouched] = useState(false);
  const [seenValue, setSeenValue] = useState(value);

  // An outside change of the value (reset, "today" shortcut) replaces the text; our own edits never do, because the
  // text they produced already parses to the new value.
  if (value !== seenValue) {
    setSeenValue(value);
    const typed = text.trim() === "" ? null : parseDateInput(text);
    if ((value || null) !== typed) setText(value ? formatDate(value) : "");
  }

  const parsed = text.trim() === "" ? null : parseDateInput(text);
  const invalid = touched && text.trim() !== "" && parsed === null;

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.value;
    const iso = next.trim() === "" ? null : parseDateInput(next);
    setText(next);
    onValueChange(iso, next);
  }

  return (
    <>
      <input
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
        size={10}
        className={cx("input", className)}
        placeholder={placeholder ?? t("date.placeholder")}
        value={text}
        onChange={handleChange}
        onBlur={(event) => {
          setTouched(true);
          onBlur?.(event);
        }}
        {...rest}
        {...definedOnly(control)}
        aria-invalid={invalid || control["aria-invalid"] ? true : undefined}
      />
      {invalid ? (
        <span className="field-error" role="alert">
          {t("date.invalid")}
        </span>
      ) : null}
    </>
  );
});
