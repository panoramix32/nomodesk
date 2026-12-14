import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from "react";
import { cx } from "./cx";

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  /** Visible label; for a checkbox without visible text pass `aria-label` instead. */
  label?: ReactNode;
}

/** A 22px checkbox (native input, so keyboard and forms work) with its label. */
export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, id, className, ...rest },
  ref,
) {
  const generated = useId();
  const inputId = id ?? generated;
  return (
    <label className={cx("check", className)} htmlFor={inputId}>
      <input ref={ref} id={inputId} type="checkbox" {...rest} />
      {label ? <span>{label}</span> : null}
    </label>
  );
});
