// The order of every people list (SPEC §3, §5): users before external associates, each by name. Kept apart from the
// service so that the repository can sort without importing the service (which itself reads through the repository).
import { normalizeGreek, type PersonKind } from "@nomodesk/shared";

const KIND_ORDER: Record<PersonKind, number> = { user: 0, external: 1 };

/** Compares two texts by their normalised Greek form (accent-, case- and final-sigma-insensitive). */
export function compareNames(a: string, b: string): number {
  const x = normalizeGreek(a);
  const y = normalizeGreek(b);
  if (x !== y) return x < y ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Users before external associates, each by name, ties by id; returns a new array. */
export function sortPeople<T extends { kind: PersonKind; fullName: string; id: string }>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      compareNames(a.fullName, b.fullName) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
