// Search text, framework-free (SPEC §4.7): the normalised query, the LIKE patterns made of it, and the SQL expression
// that gives a column the same normal form as `normalizeGreek` where the database has no stored `*_search` column.
//
// The query is normalised once, by `normalizeGreek` of packages/shared, the function that also wrote `clients.name_search`
// and `matters.title_search`. Those two columns are compared as they are. Three columns searched by the lookup have no
// normalised twin (`matters.code`, `clients.short_name`, `categories.name`): `normalizedSql` gives them the same form
// inside the statement. It is a table (`translate`), not `lower()`, for the Greek capitals: `lower()` follows the
// database's ctype, and under `C` (the test database, and any image built without a locale) it leaves Greek capitals
// alone. text.test.ts holds the table against `normalizeGreek` letter by letter.
import { normalizeGreek } from "@nomodesk/shared";
import { sql, type SQL } from "drizzle-orm";
import { PROBLEM_CODES, problem } from "../../lib/problem.js";

/** The character that escapes `%` and `_` in a pattern; the statements say `escape '!'`. */
export const LIKE_ESCAPE = "!";

/**
 * A text as a LIKE pattern that matches it literally: the escape character, `%` and `_` are escaped, so what a user types
 * is text and never a wildcard (a query of `%` cannot match every row, and `_` is not "any one character").
 */
export function escapeLike(text: string): string {
  return text.replace(/[!%_]/g, (ch) => `${LIKE_ESCAPE}${ch}`);
}

/** `%text%` and `text%` of an already normalised text, escaped. */
export function containsPattern(normalised: string): string {
  return `%${escapeLike(normalised)}%`;
}
export function prefixPattern(normalised: string): string {
  return `${escapeLike(normalised)}%`;
}

/**
 * The query of the lookup or of the duplicate hint, ready to bind: normalised by `normalizeGreek`. Empty when the text
 * has no searchable character, which is the "recent" mode of the lookup. The text has passed `assertSingleLineText`
 * before, so it holds no control character.
 */
export function searchQuery(text: string): string {
  return normalizeGreek(text);
}

/** C0 controls (tab and line breaks included: every field of these routes is one line) and DEL. */
const CONTROL = /[\u0000-\u001f\u007f]/;
/** A UTF-16 surrogate without its pair: not a character, and not storable as UTF-8. */
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** Why a text cannot be stored or searched, or null when it can. */
export function textFault(text: string): "control-character" | "encoding" | null {
  if (CONTROL.test(text)) return "control-character";
  if (LONE_SURROGATE.test(text)) return "encoding";
  return null;
}

/**
 * Refuses, with a 400 validation problem and before any database call, a single-line text field that holds a control
 * character (NUL, tab, line feed, … and DEL) or a lone surrogate. Postgres rejects the NUL character in text, which
 * would otherwise be a 500 whose logged statement carries the values. The answer names the field and the fault, never
 * the value. Fields that are absent, null or not text are skipped (the contract schema has already judged them).
 */
export function assertSingleLineText(fields: Record<string, unknown>): void {
  const errors = Object.entries(fields).flatMap(([path, value]) => {
    const fault = typeof value === "string" ? textFault(value) : null;
    return fault ? [{ path, code: fault }] : [];
  });
  if (errors.length > 0) throw problem(400, PROBLEM_CODES.validation, { errors });
}

/** Script of a normalised name column, as `compareNameKeys` ranks it: Greek, then Latin, then the rest. */
export function scriptRankSql(column: string): SQL {
  const col = sql.raw(column);
  return sql`case when ${col} ~ '^[\\u0370-\\u03ff\\u1f00-\\u1fff]' then 0 when ${col} ~ '^[a-z]' then 1 else 2 end`;
}

/** Greek capitals, accented letters and the final sigma, and what `normalizeGreek` makes of each (same order). */
export const FOLD_FROM = "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩΆΈΉΊΌΎΏΪΫάέήίόύώϊϋΐΰς";
export const FOLD_TO = "αβγδεζηθικλμνξοπρστυφχψω" + "αεηιουω" + "ιυ" + "αεηιουω" + "ιυ" + "ιυ" + "σ";

/**
 * The SQL expression that folds a text column like `normalizeGreek`: ASCII lower case, Greek capitals to lower case, tonos
 * and dialytika dropped, ς to σ. `column` is an identifier written by the caller (`c.short_name`), never user input.
 */
export function normalizedSql(column: string): SQL {
  return sql`translate(lower(${sql.raw(column)}), ${FOLD_FROM}, ${FOLD_TO})`;
}
