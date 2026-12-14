// The cursor of `GET /audit` (SPEC §5, §7): an opaque base64url JSON of the last row's (at, id), newest first. `at`
// keeps the database's microsecond precision: audit rows written in one request share the millisecond, and a cursor
// rounded to milliseconds would skip or repeat them. Ties on `at` are broken by `id`, so paging is stable when many
// rows share one timestamp. A tampered or foreign cursor answers 400 `pagination.invalid-cursor`.
import { problem } from "../../lib/problem.js";

export interface AuditCursor {
  /** UTC instant with six fractional digits, as Postgres stores it: `2026-12-14T07:00:00.123456Z`. */
  at: string;
  id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MICRO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

export function encodeAuditCursor(position: AuditCursor): string {
  return Buffer.from(JSON.stringify({ at: position.at, id: position.id }), "utf8").toString("base64url");
}

export function decodeAuditCursor(cursor: string): AuditCursor {
  const invalid = () => problem(400, "pagination.invalid-cursor");
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw invalid();
  }
  const { at, id } = (parsed ?? {}) as Partial<AuditCursor>;
  if (typeof at !== "string" || typeof id !== "string" || !MICRO_INSTANT.test(at) || !UUID.test(id)) {
    throw invalid();
  }
  // A real calendar instant (no 2026-13-45): the millisecond part must round-trip through Date unchanged.
  const ms = Date.parse(`${at.slice(0, 23)}Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 23) !== at.slice(0, 23)) throw invalid();
  return { at, id: id.toLowerCase() };
}
