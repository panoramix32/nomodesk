// What may be typed into the lookup box and sent as `q`. The API answers 400 for a control character (tab, newline) and
// for a lone surrogate in the query, and refuses more than 100 characters, so the input never holds them.
export const LOOKUP_MAX_LENGTH = 100;

const FORBIDDEN = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/gu;

/** The text as it may stay in the input: no control characters, at most 100 characters. Spaces are kept (the user is typing). */
export function cleanLookupText(value: string): string {
  const cleaned = value.replace(FORBIDDEN, "");
  return cleaned.length > LOOKUP_MAX_LENGTH ? cleaned.slice(0, LOOKUP_MAX_LENGTH) : cleaned;
}

/** The `q` of a request: the cleaned text without the spaces around it; empty means the "recent" mode. */
export function lookupParam(value: string): string {
  return cleanLookupText(value).trim();
}
