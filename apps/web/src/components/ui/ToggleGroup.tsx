"use client";
import type { ReactNode } from "react";
import { cx } from "./cx";

export interface ToggleOption<T extends string> {
  value: T;
  label: ReactNode;
}

export interface ToggleGroupProps<T extends string> {
  /** Accessible name of the group (what is being chosen). */
  label: string;
  options: ReadonlyArray<ToggleOption<T>>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/** A segmented choice of one option; each segment is a button with `aria-pressed`, as in the selected design. */
export function ToggleGroup<T extends string>({ label, options, value, onChange, className }: ToggleGroupProps<T>) {
  return (
    <div role="group" aria-label={label} className={cx("toggle", className)}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
