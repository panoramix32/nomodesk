// Cursor pagination (SPEC §5): the timeline (default 50, max 100) and the audit log (fixed 100) page by an opaque
// cursor over (instant, id), newest first. The cursor is base64url JSON; a tampered or foreign cursor answers 400
// `pagination.invalid-cursor`, never a 500.
import { problem } from "./problem.js";

export interface CursorPosition {
  /** ISO instant of the last row of the previous page. */
  at: string;
  /** Id of that row; breaks ties between rows with the same instant. */
  id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeCursor(position: CursorPosition): string {
  return Buffer.from(JSON.stringify({ at: position.at, id: position.id }), "utf8").toString("base64url");
}

export function decodeCursor(cursor: string): CursorPosition {
  const invalid = () => problem(400, "pagination.invalid-cursor");
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw invalid();
  }
  const { at, id } = (parsed ?? {}) as Partial<CursorPosition>;
  if (typeof at !== "string" || typeof id !== "string" || !UUID.test(id) || Number.isNaN(Date.parse(at))) {
    throw invalid();
  }
  return { at: new Date(at).toISOString(), id };
}

/** The page size: the default when absent, capped at the maximum. */
export function pageSize(requested: number | undefined, defaultSize: number, maxSize: number): number {
  if (requested === undefined) return defaultSize;
  return Math.max(1, Math.min(maxSize, Math.trunc(requested)));
}

/**
 * Splits `rows` fetched with `limit + 1` into the page and the next cursor (null on the last page).
 */
export function pageOf<T>(rows: T[], limit: number, positionOf: (row: T) => CursorPosition): {
  items: T[];
  nextCursor: string | null;
} {
  if (rows.length <= limit) return { items: rows, nextCursor: null };
  const items = rows.slice(0, limit);
  return { items, nextCursor: encodeCursor(positionOf(items[items.length - 1] as T)) };
}
