// Stable keys of the enumerations stored as text with a CHECK constraint (SPEC §3, §3.1). Text plus CHECK instead of a
// Postgres enum type: a later value is one follow-up migration that replaces the constraint, and no type name lives in
// the schema search path. packages/shared holds the same keys for the contract; these are the database's copy.
import { type SQL, sql } from "drizzle-orm";
import { type AnyPgColumn } from "drizzle-orm/pg-core";

export const personKinds = ["user", "external"] as const;
export const offsetUnits = ["days", "months"] as const;
export const ownerModes = ["lead", "person"] as const;
export const clientTypes = ["natural", "natural_joint", "legal", "foreign_legal"] as const;
export const matterStatuses = ["active", "archived"] as const;
export const actionStatuses = ["open", "done"] as const;
export const dueSources = ["template", "manual"] as const;
export const eventKinds = [
  "note",
  "call",
  "meeting",
  "office_visit",
  "drafting",
  "opinion",
  "service",
  "document_received",
  "filing",
] as const;
export const eventSources = ["composer", "quick"] as const;
export const linkKinds = ["dropbox", "email", "other"] as const;

/** SQL list literal for a CHECK constraint: `('a', 'b')`. Keys are fixed identifiers, never user input. */
export function sqlList(values: readonly string[]): string {
  if (values.length === 0) throw new Error("an enumeration needs at least one key");
  for (const v of values) {
    if (!/^[a-z_]+$/.test(v)) throw new Error(`enumeration key "${v}" is not a plain identifier`);
  }
  return `(${values.map((v) => `'${v}'`).join(", ")})`;
}

/** CHECK expression `<column> in ('a', 'b')`. */
export function inList(column: AnyPgColumn, values: readonly string[]): SQL {
  return sql`${column} in ${sql.raw(sqlList(values))}`;
}
