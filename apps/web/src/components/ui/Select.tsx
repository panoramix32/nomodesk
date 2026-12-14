"use client";
import { forwardRef, type SelectHTMLAttributes } from "react";
import { cx } from "./cx";
import { useFieldControl } from "./Field";
import { definedOnly } from "./TextInput";

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement>;

/** A native select (keeps the platform's keyboard and screen reader behaviour). Pass `<option>` children. */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { id, className, "aria-describedby": describedBy, children, ...rest },
  ref,
) {
  const control = useFieldControl({ id, describedBy });
  return (
    <select ref={ref} className={cx("input", className)} {...rest} {...definedOnly(control)}>
      {children}
    </select>
  );
});
