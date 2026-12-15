// How a row of the access log is shown. Nothing is resolved or invented: the time in the Athens business timezone (the
// shared formatters), the actor's name as the API sends it, the action and entity type as catalogue words when known and
// as the API's own word otherwise, and `meta` as the field names and counts the API returns.
import { formatDate, formatTime, type AuditEntry } from "@nomodesk/shared";

/** `14/12/2026 10:15` in Athens time. */
export function auditTime(at: string): string {
  return `${formatDate(at)} ${formatTime(at)}`;
}

export type MetaPart =
  { kind: "fields"; names: string[] } | { kind: "count"; key: string; value: number } | { kind: "other"; key: string };

/** The members of `meta`, `fields` first, then the counts by key. */
export function metaParts(meta: AuditEntry["meta"]): MetaPart[] {
  const parts: MetaPart[] = [];
  const fields = meta.fields;
  if (Array.isArray(fields) && fields.every((name) => typeof name === "string") && fields.length > 0) {
    parts.push({ kind: "fields", names: fields as string[] });
  }
  for (const key of Object.keys(meta).sort()) {
    if (key === "fields") continue;
    const value = meta[key];
    parts.push(
      typeof value === "number" && Number.isSafeInteger(value) ? { kind: "count", key, value } : { kind: "other", key },
    );
  }
  return parts;
}

/** A catalogue key of next-intl may not contain a dot; the API's words are plain identifiers, anything else is shown as is. */
export function catalogueKey(word: string): string | null {
  return /^[a-z][a-z0-9_]*$/.test(word) ? word : null;
}

/** Ids are long; the table shows their first block and keeps the full value in the cell's `title`. */
export function shortId(id: string | null): string {
  if (!id) return "";
  return id.length > 8 ? id.slice(0, 8) : id;
}
