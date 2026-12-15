// Greek-aware text normalisation for search, sorting and duplicate hints (SPEC §3, §4.6, §4.7).

const COMBINING_MARKS = /[\u0300-\u036f]/g;

/**
 * Accent-, case- and final-sigma-insensitive form of a text: decomposes (NFD), drops combining marks (tonos,
 * dialytika, so ΐ → ι and ΰ → υ), lower-cases, maps ς to σ and collapses whitespace. Latin text is lower-cased the
 * same way. Stored `*_search` columns and queries both go through this function.
 */
export function normalizeGreek(text: string): string {
  return text
    .normalize("NFD")
    .replace(COMBINING_MARKS, "")
    .toLowerCase()
    .replace(/ς/g, "σ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Compares two texts by Unicode code point (not by UTF-16 code unit, which misorders astral characters). */
export function compareCodePoints(a: string, b: string): number {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const x = a.codePointAt(i) as number;
    const y = b.codePointAt(j) as number;
    if (x !== y) return x < y ? -1 : 1;
    i += x > 0xffff ? 2 : 1;
    j += y > 0xffff ? 2 : 1;
  }
  const restA = a.length - i;
  const restB = b.length - j;
  return restA === restB ? 0 : restA < restB ? -1 : 1;
}

const GREEK_LETTER = /^\p{Script=Greek}/u;
const LATIN_LETTER = /^\p{Script=Latin}/u;

/** 0 for a text starting with a Greek letter, 1 with a Latin letter, 2 otherwise (digits, symbols, empty). */
function scriptRank(normalised: string): number {
  if (GREEK_LETTER.test(normalised)) return 0;
  if (LATIN_LETTER.test(normalised)) return 1;
  return 2;
}

/**
 * The name order of SPEC §4.11 (clients on Φάκελοι, the closing line and `GET /clients`). Names are compared on
 * `normalizeGreek(name)`: first by the script of the first character (Greek, then Latin, then anything else), then by
 * code point of the normalised text (alphabetical inside each script, regardless of case, accents and final sigma),
 * then by code point of the name as written. Equal names compare 0; the caller breaks that tie by id. Independent of
 * any database collation, so the order is the same everywhere.
 */
export function compareNamesGreekFirst(a: string, b: string): number {
  return compareNameKeys(nameSortKey(a), nameSortKey(b));
}

/** The precomputed sort key of a name for {@link compareNamesGreekFirst} (normalised once, not on every comparison). */
export interface NameSortKey {
  script: number;
  normalised: string;
  name: string;
}

export function nameSortKey(name: string): NameSortKey {
  const normalised = normalizeGreek(name);
  return { script: scriptRank(normalised), normalised, name };
}

/** {@link compareNamesGreekFirst} on precomputed keys. */
export function compareNameKeys(a: NameSortKey, b: NameSortKey): number {
  return a.script - b.script || compareCodePoints(a.normalised, b.normalised) || compareCodePoints(a.name, b.name);
}

/**
 * A new array of the items in the name order of SPEC §4.11 (Greek before Latin), ties by id: each name is normalised
 * once (decorate, sort, undecorate), so sorting n items costs n normalisations rather than n log n.
 */
export function sortByNameGreekFirst<T extends { name: string; id: string }>(items: readonly T[]): T[] {
  return items
    .map((item) => ({ item, key: nameSortKey(item.name) }))
    .sort((a, b) => compareNameKeys(a.key, b.key) || compareCodePoints(a.item.id, b.item.id))
    .map(({ item }) => item);
}

/** True when the normalised query occurs in any of the normalised fields. */
export function matchesQuery(query: string, ...fields: ReadonlyArray<string | null | undefined>): boolean {
  const q = normalizeGreek(query);
  if (!q) return true;
  return fields.some((field) => field != null && normalizeGreek(field).includes(q));
}

/** Longest note quoted on a client card's folder card, in user-perceived characters, ellipsis included. */
export const NOTE_EXCERPT_MAX = 170;

const ELLIPSIS = "…";

/** User-perceived characters (grapheme clusters) of a text; code points where Intl.Segmenter is missing. */
function* graphemes(text: string): Generator<string> {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    for (const part of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) yield part.segment;
    return;
  }
  yield* text;
}

/**
 * The start of `text` in at most `max` user-perceived characters: the text itself when it fits, otherwise the first
 * `max - 1` characters (trailing whitespace dropped) and "…". It cuts between grapheme clusters, so a surrogate pair,
 * an emoji sequence or a letter with its combining accent is never split.
 */
export function excerpt(text: string, max: number = NOTE_EXCERPT_MAX): string {
  if (!Number.isInteger(max) || max < 1) throw new RangeError(`excerpt length must be a positive integer: ${max}`);
  // A UTF-16 length within the limit means the grapheme count is too.
  if (text.length <= max) return text;
  const kept: string[] = [];
  let count = 0;
  for (const g of graphemes(text)) {
    count += 1;
    if (count > max) break;
    kept.push(g);
  }
  if (count <= max) return text;
  return kept.slice(0, max - 1).join("").trimEnd() + ELLIPSIS;
}

/** Minimum number of normalised characters before the duplicate check runs. */
export const DUPLICATE_MIN_CHARS = 4;
/** At most this many possible duplicates are shown. */
export const DUPLICATE_MAX_RESULTS = 3;

/**
 * Possible duplicate of a new client (SPEC §4.7): the normalised name or short name contains the query, or a query
 * word of at least 4 characters is the start of a word in the name. Queries shorter than 4 characters never match.
 */
export function isPossibleDuplicate(query: string, client: { name: string; shortName?: string | null }): boolean {
  const q = normalizeGreek(query);
  if (q.length < DUPLICATE_MIN_CHARS) return false;
  const name = normalizeGreek(client.name);
  const shortName = client.shortName ? normalizeGreek(client.shortName) : "";
  if (name.includes(q) || (shortName !== "" && shortName.includes(q))) return true;
  const nameWords = name.split(" ");
  return q
    .split(" ")
    .filter((word) => word.length >= DUPLICATE_MIN_CHARS)
    .some((word) => nameWords.some((nameWord) => nameWord.startsWith(word)));
}

// ---------------------------------------------------------------------------------------------------------------------
// The free-text rule (SPEC §5.2, §5.4, ADR-31)
// ---------------------------------------------------------------------------------------------------------------------

/** Why a free text cannot be accepted: a control character, or a UTF-16 surrogate without its pair. */
export type TextFaultCode = "control-character" | "encoding";

export interface TextFaultOptions {
  /** True only for the event note, the step "Πώς" note and the invoice note: tab, LF and CR are then accepted. */
  multiline: boolean;
}

/**
 * Why `text` cannot be stored, or null when it can (SPEC §5.2): U+0000 to U+001F and U+007F are control characters,
 * except tab (U+0009), line feed (U+000A) and carriage return (U+000D) in a multi-line field; a high surrogate without
 * a low one after it, or a low surrogate without a high one before it, is an encoding fault. A control character wins
 * over an encoding fault, as the client routes of wave 2 answered. One pass over the UTF-16 code units, no regular
 * expression, so a 10 000-character note costs 10 000 steps whatever it holds. C1 controls (U+0080 to U+009F) are
 * not in the rule of §5.2 and are accepted.
 */
export function textFault(text: string, options: TextFaultOptions): TextFaultCode | null {
  let encoding = false;
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    if (unit < 0x20 || unit === 0x7f) {
      if (options.multiline && (unit === 0x09 || unit === 0x0a || unit === 0x0d)) continue;
      return "control-character";
    }
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) i += 1;
      else encoding = true;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      encoding = true;
    }
  }
  return encoding ? "encoding" : null;
}

/** The part of a zod refinement context that {@link freeTextCheck} uses (zod's `RefinementCtx` satisfies it). */
export interface TextIssueSink {
  addIssue(issue: { code: "custom"; message: string; params: { code: TextFaultCode } }): void;
}

/**
 * The text rule as a zod refinement (`z.string().superRefine(freeTextCheck({ multiline: false }))`): a fault is one
 * issue at the field's own path whose `message` and `params.code` are the fault code, never the offending text. It
 * runs on the text as sent, before any trim, so a trailing line break in a one-line field is refused, not trimmed away.
 */
export function freeTextCheck(options: TextFaultOptions): (text: string, ctx: TextIssueSink) => void {
  return (text, ctx) => {
    const fault = textFault(text, options);
    if (fault) ctx.addIssue({ code: "custom", message: fault, params: { code: fault } });
  };
}
