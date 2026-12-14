// The cursor of `GET /matters/:matterId/events` (SPEC §5): an opaque base64url JSON of the last row's sort key, newest
// first. The timeline orders by (occurred_on desc, start_time desc nulls last, created_at desc, id desc), so the
// cursor carries all four. `at` (created_at) keeps the database's microsecond precision: lib/pagination's decodeCursor
// truncates to milliseconds and would skip or repeat rows that share one. A tampered or foreign cursor answers 400
// `pagination.invalid-cursor`, never a 500.
import { problem } from "../../lib/problem.js";

export interface TimelineCursor {
  /** Civil date `YYYY-MM-DD` of the last row. */
  on: string;
  /** `HH:mm` start time of the last row, null when it had none (it then sorts after the timed ones of its day). */
  time: string | null;
  /** created_at in UTC with six fractional digits, as Postgres stores it: `2026-12-14T07:00:00.123456Z`. */
  at: string;
  id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MICRO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

export function encodeTimelineCursor(position: TimelineCursor): string {
  const { on, time, at, id } = position;
  return Buffer.from(JSON.stringify({ on, time, at, id }), "utf8").toString("base64url");
}

function isRealDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

export function decodeTimelineCursor(cursor: string): TimelineCursor {
  const invalid = () => problem(400, "pagination.invalid-cursor");
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw invalid();
  }
  const { on, time, at, id } = (parsed ?? {}) as Partial<Record<keyof TimelineCursor, unknown>>;
  if (typeof on !== "string" || !isRealDate(on)) throw invalid();
  if (time !== null && (typeof time !== "string" || !TIME.test(time))) throw invalid();
  if (typeof at !== "string" || !MICRO_INSTANT.test(at)) throw invalid();
  if (typeof id !== "string" || !UUID.test(id)) throw invalid();
  const ms = Date.parse(`${at.slice(0, 23)}Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 23) !== at.slice(0, 23)) throw invalid();
  return { on, time: time ?? null, at, id: id.toLowerCase() };
}
