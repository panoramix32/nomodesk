"use client";
import { createContext, useContext, useId, type ReactNode } from "react";
import { useTranslations } from "next-intl";

interface FieldControl {
  id: string;
  describedBy: string | undefined;
  invalid: boolean;
  required: boolean;
}

const FieldContext = createContext<FieldControl | null>(null);

/** What a control inside a Field needs: the id its label points to, its description ids and its invalid state. */
export function useFieldControl(own: { id?: string | undefined; describedBy?: string | undefined }): {
  id: string | undefined;
  "aria-describedby": string | undefined;
  "aria-invalid": true | undefined;
  "aria-required": true | undefined;
} {
  const field = useContext(FieldContext);
  const describedBy = [own.describedBy, field?.describedBy].filter(Boolean).join(" ") || undefined;
  return {
    id: own.id ?? field?.id,
    "aria-describedby": describedBy,
    "aria-invalid": field?.invalid ? true : undefined,
    "aria-required": field?.required ? true : undefined,
  };
}

export interface FieldProps {
  label: ReactNode;
  /** Short help below the control. */
  hint?: ReactNode;
  /** Validation message, already in Greek (from the catalogue). Marks the control invalid. */
  error?: ReactNode;
  required?: boolean;
  /** Shows the "optional" marker after the label. */
  optional?: boolean;
  className?: string;
  children: ReactNode;
}

/** A labelled form row. Controls placed inside (TextInput, DateInput, Select) pick up the id, hint and error wiring. */
export function Field({ label, hint, error, required = false, optional = false, className, children }: FieldProps) {
  const t = useTranslations("common");
  const base = useId();
  const id = `${base}-control`;
  const hintId = hint ? `${base}-hint` : undefined;
  const errorId = error ? `${base}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <FieldContext.Provider value={{ id, describedBy, invalid: Boolean(error), required }}>
      <div className={className ? `field ${className}` : "field"}>
        <label className="field-label" htmlFor={id}>
          {label}
          {optional ? <span className="opt"> ({t("optional")})</span> : null}
        </label>
        {children}
        {error ? (
          <div className="field-error" id={errorId} role="alert">
            {error}
          </div>
        ) : null}
        {/* The hint sits below the control (as in the design), so two fields side by side keep their inputs level. */}
        {hint ? (
          <div className="field-hint" id={hintId}>
            {hint}
          </div>
        ) : null}
      </div>
    </FieldContext.Provider>
  );
}
