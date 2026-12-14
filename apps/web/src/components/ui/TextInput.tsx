"use client";
import { forwardRef, type InputHTMLAttributes } from "react";
import { cx } from "./cx";
import { useFieldControl } from "./Field";

export type TextInputProps = InputHTMLAttributes<HTMLInputElement>;

/** A single-line text input. Inside a Field it is labelled and described automatically. */
export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  { id, className, type = "text", "aria-describedby": describedBy, ...rest },
  ref,
) {
  const control = useFieldControl({ id, describedBy });
  return <input ref={ref} type={type} className={cx("input", className)} {...rest} {...definedOnly(control)} />;
});

/** Drops undefined entries so they do not override props with the same name. */
export function definedOnly<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}
