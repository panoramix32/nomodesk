"use client";
// What a failed write may say: the catalogue text of its problem code (errors.codes.*), or the screen's own sentence when
// the code has no text yet. The message of an exception or of a problem title is never shown.
import { isApiError, type ApiFieldError } from "@nomodesk/api-client";
import { useTranslations } from "next-intl";
import { problemKey } from "@/lib/problems";

type CodeTranslator = ((key: string) => string) & { has(key: string): boolean };

export interface ProblemText {
  /** The sentence for a problem code, or null when the catalogue has none. */
  ofCode: (code: string) => string | null;
  /** The sentence for a failed request, or `fallback` when its code has no text (or the failure carries no code). */
  ofError: (error: unknown, fallback: string) => string;
}

export function useProblemText(): ProblemText {
  const codes = useTranslations("errors.codes") as unknown as CodeTranslator;
  const ofCode = (code: string): string | null => {
    const key = problemKey(code);
    return codes.has(key) ? codes(key) : null;
  };
  return {
    ofCode,
    ofError: (error, fallback) => (isApiError(error) ? (ofCode(error.code) ?? fallback) : fallback),
  };
}

/** The field errors of a validation failure (`errors[{ path, code }]`), or none for any other failure. */
export function fieldErrorsOf(error: unknown): ApiFieldError[] {
  return isApiError(error) && error.errors ? error.errors : [];
}

/** The first field error whose path is `path` or starts with `path.`. */
export function fieldErrorFor(errors: readonly ApiFieldError[], path: string): ApiFieldError | undefined {
  return errors.find((entry) => entry.path === path || entry.path.startsWith(`${path}.`));
}
