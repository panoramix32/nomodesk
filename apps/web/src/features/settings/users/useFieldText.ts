"use client";
// Greek text for a field fault: a local fault from the catalogue of this section, a code of the API from the errors
// catalogue first, then this section's field codes, then a plain "not valid". A title or detail of the API is never shown.
import { useTranslations } from "next-intl";
import { useProblemText } from "@/features/new-client/useProblemText";
import { problemKey } from "@/lib/problems";
import { LIMITS, type LocalFault } from "./form";

type Translator = ((key: string, values?: Record<string, string | number>) => string) & { has(key: string): boolean };

export interface FieldText {
  ofCode: (code: string) => string;
  ofFault: (fault: LocalFault) => string;
}

export function useFieldText(): FieldText {
  const problems = useProblemText();
  const t = useTranslations("settingsUsers") as unknown as Translator;
  return {
    ofCode: (code) => {
      const fromErrors = problems.ofCode(code);
      if (fromErrors) return fromErrors;
      const key = `fieldCodes.${problemKey(code)}`;
      return t.has(key) ? t(key) : t("fieldCodes.invalid");
    },
    ofFault: (fault) =>
      fault.field === "rate" ? t(`rate.errors.${fault.key}`) : t(`errors.${fault.key}`, { max: LIMITS[fault.field] }),
  };
}
