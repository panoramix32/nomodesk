"use client";
// The Greek sentence for the code of a field error of the API: the catalogue of the errors (`errors.codes`) first, then the
// field codes of this screen (`finance.fieldCodes`), then a plain "not valid". A title or detail of the API is never shown.
import { useTranslations } from "next-intl";
import { useProblemText } from "@/features/new-client/useProblemText";
import { problemKey } from "@/lib/problems";

type Translator = ((key: string) => string) & { has(key: string): boolean };

export function useFieldText(): (code: string) => string {
  const problems = useProblemText();
  const own = useTranslations("finance.fieldCodes") as unknown as Translator;
  return (code) => {
    const fromErrors = problems.ofCode(code);
    if (fromErrors) return fromErrors;
    const key = problemKey(code);
    return own.has(key) ? own(key) : own("invalid");
  };
}
