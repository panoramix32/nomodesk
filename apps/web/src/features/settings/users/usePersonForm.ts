"use client";
// State of one person form: what was typed (never lost by a failure), the errors on their fields and the focus on the first.
import { useRef, useState } from "react";
import { checkDraft, FIELD_ORDER, type Draft, type FormKind, type PersonField } from "./form";
import type { FieldErrors, FieldRefs } from "./PersonFields";
import type { FieldCodes } from "./problem";
import { useFieldText } from "./useFieldText";

export interface PersonForm {
  draft: Draft;
  errors: FieldErrors;
  refs: FieldRefs;
  change: (field: PersonField, value: string) => void;
  /** Runs the local checks; shows the faults and returns false when there are any. */
  validate: () => boolean;
  /** Puts the API's field codes on their fields. */
  showCodes: (codes: FieldCodes) => void;
}

export function usePersonForm(kind: FormKind, initial: Draft): PersonForm {
  const text = useFieldText();
  const [draft, setDraft] = useState<Draft>(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const fullName = useRef<HTMLInputElement>(null);
  const initials = useRef<HTMLInputElement>(null);
  const email = useRef<HTMLInputElement>(null);
  const roleTitle = useRef<HTMLInputElement>(null);
  const office = useRef<HTMLInputElement>(null);
  const rate = useRef<HTMLInputElement>(null);
  const refs: FieldRefs = { fullName, initials, email, roleTitle, office, rate };

  function show(next: FieldErrors) {
    setErrors(next);
    const first = FIELD_ORDER.find((field) => next[field] !== undefined);
    if (first) refs[first]?.current?.focus();
  }

  return {
    draft,
    errors,
    refs,
    change: (field, value) => {
      setDraft((current) => ({ ...current, [field]: value }));
      setErrors((current) => {
        if (current[field] === undefined) return current;
        const next = { ...current };
        delete next[field];
        return next;
      });
    },
    validate: () => {
      const faults = checkDraft(kind, draft);
      if (faults.length === 0) {
        setErrors({});
        return true;
      }
      show(Object.fromEntries(faults.map((fault) => [fault.field, text.ofFault(fault)])));
      return false;
    },
    showCodes: (codes) => {
      show(Object.fromEntries(Object.entries(codes).map(([field, code]) => [field, text.ofCode(code as string)])));
    },
  };
}
