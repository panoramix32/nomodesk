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
