// Wave 0 acceptance test of the field limits of SPEC 5.2, table-driven over the request schemas. The maximums are
// written out here from the spec, not read from the code's constants.
import { describe, expect, it } from "vitest";
import type { ZodType } from "zod";
import {
  CreateActionRequest,
  CreateCategoryRequest,
  CreateClientRequest,
  CreateEventRequest,
  InviteUserRequest,
  LookupQuery,
  OpenMatterRequest,
  RecordInvoiceRequest,
  SaveExternalRequest,
  SaveTemplateRequest,
} from "@nomodesk/shared";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A syntactically valid email address of exactly `length` characters (local part 64, domain labels 63 at most). */
function emailOfLength(length: number): string {
  const local = "a".repeat(64);
  const domainLength = length - local.length - 1;
  // domain = label(63) . label(63) . label(rest)
  const rest = domainLength - 63 - 1 - 63 - 1;
  return `${local}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(rest)}`;
}

interface LimitCase {
  field: string;
  schema: ZodType;
  /** The request with every required field valid; `make` fills the field under test. */
  base: Record<string, unknown>;
  /** Property path inside the request, e.g. ["note"] or ["links", 0, "url"]. */
  at: Array<string | number>;
  max: number;
  /** Value of exactly n characters; defaults to a run of "a". */
  value?: (n: number) => string;
}

const client = { name: "Πελάτης" };
const matter = { clientId: id(1), categoryId: id(2), title: "Φάκελος", leadPersonId: id(3) };
const step = { title: "Βήμα", ownerPersonId: id(3), dueOn: null };
const event = { occurredOn: "2026-12-14", note: "Σημείωση" };

const cases: LimitCase[] = [
  { field: "event note", schema: CreateEventRequest, base: event, at: ["note"], max: 10_000 },
  { field: "matter title", schema: OpenMatterRequest, base: matter, at: ["title"], max: 300 },
  { field: "step title", schema: CreateActionRequest, base: step, at: ["title"], max: 300 },
  { field: "step how note", schema: CreateActionRequest, base: step, at: ["howNote"], max: 1_000 },
  { field: "client name", schema: CreateClientRequest, base: client, at: ["name"], max: 200 },
  { field: "client short name", schema: CreateClientRequest, base: client, at: ["shortName"], max: 60 },
  { field: "counterparty", schema: OpenMatterRequest, base: matter, at: ["counterparty"], max: 300 },
  { field: "contact name", schema: CreateClientRequest, base: client, at: ["contactName"], max: 300 },
  {
    field: "role title",
    schema: SaveExternalRequest,
    base: { fullName: "Μαρίνα Κώστα" },
    at: ["roleTitle"],
    max: 300,
  },
  {
    field: "role title of an invited user",
    schema: InviteUserRequest,
    base: { fullName: "Νίκος Παπαδάκης", email: "np@example.org" },
    at: ["roleTitle"],
    max: 300,
  },
  { field: "client email", schema: CreateClientRequest, base: client, at: ["email"], max: 254, value: emailOfLength },
  {
    field: "invited user email",
    schema: InviteUserRequest,
    base: { fullName: "Νίκος Παπαδάκης" },
    at: ["email"],
    max: 254,
    value: emailOfLength,
  },
  { field: "phone", schema: CreateClientRequest, base: client, at: ["phone"], max: 60 },
  { field: "city", schema: CreateClientRequest, base: client, at: ["city"], max: 60 },
  { field: "client Dropbox reference", schema: CreateClientRequest, base: client, at: ["dropboxRef"], max: 500 },
  { field: "matter Dropbox reference", schema: OpenMatterRequest, base: matter, at: ["dropboxRef"], max: 500 },
  {
    field: "link URL",
    schema: CreateEventRequest,
    base: event,
    at: ["links", 0, "url"],
    max: 2_048,
    value: (n) => "https://example.org/" + "a".repeat(n - "https://example.org/".length),
  },
  {
    field: "invoice external number",
    schema: RecordInvoiceRequest,
    base: { clientId: id(1), issuedOn: "2026-12-14", netCents: 10_000 },
    at: ["externalNumber"],
    max: 40,
  },
  { field: "category name", schema: CreateCategoryRequest, base: { groupName: "Ομάδα" }, at: ["name"], max: 120 },
  {
    field: "template name",
    schema: SaveTemplateRequest,
    base: { categoryId: id(2), steps: [] },
    at: ["name"],
    max: 120,
  },
  { field: "lookup query", schema: LookupQuery, base: {}, at: ["q"], max: 100 },
];

/** `base` with `value` placed at `at`, creating the objects and arrays on the way. */
function withValue(base: Record<string, unknown>, at: Array<string | number>, value: string): Record<string, unknown> {
  const place = (node: unknown, rest: Array<string | number>): unknown => {
    const [key, ...tail] = rest;
    if (key === undefined) return value;
    if (typeof key === "number") {
      const list = Array.isArray(node) ? [...node] : [];
      list[key] = place(list[key], tail);
      return list;
    }
    const object = { ...((node ?? {}) as Record<string, unknown>) };
    object[key] = place(object[key], tail);
    return object;
  };
  return place(base, at) as Record<string, unknown>;
}

describe("AC-LIM-1: field limits of the request schemas", () => {
  it("AC-LIM-1: a value of exactly the maximum is accepted and one character more fails on that field", () => {
    expect(cases.length).toBeGreaterThanOrEqual(19);
    for (const c of cases) {
      const make = c.value ?? ((n: number) => "a".repeat(n));
      const atMax = c.schema.safeParse(withValue(c.base, c.at, make(c.max)));
      expect(atMax.success, `${c.field}: exactly ${c.max} accepted`).toBe(true);

      const tooLong = c.schema.safeParse(withValue(c.base, c.at, make(c.max + 1)));
      expect(tooLong.success, `${c.field}: ${c.max + 1} rejected`).toBe(false);
      if (!tooLong.success) {
        const paths = tooLong.error.issues.map((issue) => issue.path.join("."));
        expect(paths, `${c.field}: issue path`).toContain(c.at.join("."));
      }
    }
  });
});
