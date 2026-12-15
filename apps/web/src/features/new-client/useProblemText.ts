"use client";
// The catalogue sentence of a problem code (errors.codes.*). The text of an exception or of a problem title is never shown.
import { useTranslations } from "next-intl";
import { problemKey } from "@/lib/problems";

type CodeTranslator = ((key: string) => string) & { has(key: string): boolean };

export function useProblemText(): { ofCode: (code: string) => string | null } {
  const codes = useTranslations("errors.codes") as unknown as CodeTranslator;
  return {
    ofCode: (code) => {
      const key = problemKey(code);
      return codes.has(key) ? codes(key) : null;
    },
  };
}
