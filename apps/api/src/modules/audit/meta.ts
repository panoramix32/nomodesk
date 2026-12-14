// The allow-list of `audit_log.meta` (SPEC §7): changed field names, counts and lengths, nothing else. A caller cannot
// pass free text (a name, a note, a search term, an amount written as text) through it: every key and value outside the
// allow-list is dropped before the insert, and the recorder logs the dropped key names (never their values).
//
// Kept:
//   fields                       an array of field names (identifiers such as `phone`, `leadPersonId`), at most 64
//   count, length                a non-negative integer
//   <name>Count, <name>Length    a non-negative integer (`matterCount`, `stepCount`, `noteLength`)
import type { AuditMetaValue } from "../../lib/audit.js";

export const MAX_META_FIELDS = 64;

/** A field name: starts with a letter, then letters, digits, `_` or `.`, at most 64 characters. */
const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_.]{0,63}$/;
/** A count or length key: `count`, `length`, or a camelCase name ending in `Count` / `Length`. */
const NUMERIC_KEY = /^(?:count|length|[a-z][A-Za-z0-9]{0,47}(?:Count|Length))$/;

export interface SanitizedMeta {
  meta: Record<string, string[] | number>;
  /** Keys that were not kept (names only; values are never reported). */
  dropped: string[];
}

function isFieldList(value: AuditMetaValue | undefined): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_META_FIELDS &&
    value.every((item) => typeof item === "string" && FIELD_NAME.test(item))
  );
}

function isCount(value: AuditMetaValue | undefined): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** A key name safe to write into a log line (a dropped key may itself be free text). */
function reportableKey(key: string): string {
  return FIELD_NAME.test(key) ? key : "<invalid key>";
}

/** Keeps the allow-listed members of `meta`; everything else is dropped and reported by key name. */
export function sanitizeAuditMeta(meta: Record<string, AuditMetaValue> | undefined): SanitizedMeta {
  const kept: Record<string, string[] | number> = {};
  const dropped: string[] = [];
  if (!meta) return { meta: kept, dropped };
  for (const [key, value] of Object.entries(meta)) {
    if (key === "fields" && isFieldList(value)) {
      kept.fields = [...new Set(value)];
    } else if (NUMERIC_KEY.test(key) && isCount(value)) {
      kept[key] = value;
    } else {
      dropped.push(reportableKey(key));
    }
  }
  return { meta: kept, dropped };
}
