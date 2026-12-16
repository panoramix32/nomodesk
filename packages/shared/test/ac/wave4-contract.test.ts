// Wave 4 acceptance tests of the shared package (SPEC §4.2, §5.5, ADR-33, ADR-36, ADR-38): the Idempotency-Key contract, the
// four problem codes and the matter count of a category. New exports are read from the package namespace, so a missing
// export fails an assertion, not an import.
import { describe, expect, it } from "vitest";
import type { ZodType } from "zod";
import * as shared from "@nomodesk/shared";
import { CategorySchema, PROBLEM_CODES } from "@nomodesk/shared";

const exported = (name: string): unknown => (shared as Record<string, unknown>)[name];

const UUID = "123e4567-e89b-42d3-a456-426614174000";
const CATEGORY = { id: "11111111-1111-4111-8111-111111111111", name: "Κληρονομικό", groupName: "Αστικό", sortOrder: 4, archived: false };

describe("AC-CONTRACT-7: the contract of wave 4", () => {
  it("AC-CONTRACT-7: IDEMPOTENCY_HEADER is Idempotency-Key and IDEMPOTENCY_TTL_HOURS is 24", () => {
    expect(exported("IDEMPOTENCY_HEADER")).toBe("Idempotency-Key");
    expect(exported("IDEMPOTENCY_TTL_HOURS")).toBe(24);
  });

  it("AC-CONTRACT-7: IdempotencyKey accepts a UUID, 16 characters and 64 characters of A-Z a-z 0-9 - _, and refuses 15 characters, 65 characters, a space and a Greek letter", () => {
    const schema = exported("IdempotencyKey") as ZodType | undefined;
    expect(schema, "IdempotencyKey is exported").toBeDefined();
    const accepts = (value: string) => schema?.safeParse(value).success;
    expect(accepts(UUID), "a UUID").toBe(true);
    expect(accepts("aB3-_".repeat(4).slice(0, 16)), "16 characters").toBe(true);
    expect(accepts("aB3-_9".repeat(11).slice(0, 64)), "64 characters").toBe(true);
    expect(accepts("a".repeat(15)), "15 characters").toBe(false);
    expect(accepts("a".repeat(65)), "65 characters").toBe(false);
    expect(accepts("abcdefgh ijklmnop"), "a text with a space").toBe(false);
    expect(accepts("abcdefghαijklmnop"), "a text with a Greek letter").toBe(false);
  });

  it("AC-CONTRACT-7: 100 calls of newIdempotencyKey give 100 different values and IdempotencyKey accepts each", () => {
    const make = exported("newIdempotencyKey") as (() => string) | undefined;
    const schema = exported("IdempotencyKey") as ZodType | undefined;
    expect(make, "newIdempotencyKey is exported").toBeTypeOf("function");
    expect(schema, "IdempotencyKey is exported").toBeDefined();
    const keys = Array.from({ length: 100 }, () => (make as () => string)());
    expect(new Set(keys).size, "100 different values").toBe(100);
    expect(keys.filter((key) => !schema?.safeParse(key).success), "values IdempotencyKey refuses").toEqual([]);
  });

  it("AC-CONTRACT-7: routes.actionQuickTime.idempotent and routes.eventCreate.idempotent are true and no other route has that property", () => {
    const table = shared.routes as unknown as Record<string, Record<string, unknown>>;
    expect(table.actionQuickTime?.idempotent, "routes.actionQuickTime.idempotent").toBe(true);
    expect(table.eventCreate?.idempotent, "routes.eventCreate.idempotent").toBe(true);
    const marked = Object.entries(table)
      .filter(([, entry]) => "idempotent" in entry)
      .map(([name]) => name)
      .sort();
    expect(marked, "the routes that have the property").toEqual(["actionQuickTime", "eventCreate"]);
  });

  it("AC-CONTRACT-7: PROBLEM_CODES holds idempotencyKeyInvalid, idempotencyKeyReused, personRemoved and mailFailed with their values", () => {
    const codes = PROBLEM_CODES as Record<string, string | undefined>;
    expect(codes.idempotencyKeyInvalid).toBe("idempotency.key-invalid");
    expect(codes.idempotencyKeyReused).toBe("idempotency.key-reused");
    expect(codes.personRemoved).toBe("person.removed");
    expect(codes.mailFailed).toBe("mail.failed");
  });

  it("AC-CONTRACT-7: CategorySchema refuses an otherwise valid category without matterCount and accepts one with matterCount 0", () => {
    expect(CategorySchema.safeParse(CATEGORY).success, "without matterCount").toBe(false);
    expect(CategorySchema.safeParse({ ...CATEGORY, matterCount: 0 }).success, "with matterCount 0").toBe(true);
  });
});
