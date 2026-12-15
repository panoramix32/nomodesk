import type { Client } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import {
  EMPTY_VALUES,
  invalidFields,
  nameFromQuery,
  suggestDropboxRef,
  toCreateBody,
  toUpdateBody,
  valuesOf,
} from "./form";

const base: Client = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Ελένη Παπά",
  shortName: null,
  type: "natural",
  taxId: "123456789",
  city: "Βέροια",
  contactName: null,
  phone: "2331000000",
  email: null,
  dropboxRef: null,
  clientSince: 2020,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("the client form values", () => {
  it("sends only what was filled in, with the name on one line and the ΑΦΜ without spaces", () => {
    const body = toCreateBody({ ...EMPTY_VALUES, name: "  Ελένη \n Παπά ", taxId: "123 456 789", phone: " " });
    expect(body).toEqual({ name: "Ελένη Παπά", type: "natural", taxId: "123456789" });
  });

  it("names the invalid fields in page order: empty name, ΑΦΜ of 5 digits, a malformed email, a control character", () => {
    expect(invalidFields({ ...EMPTY_VALUES, taxId: "12345", email: "abc" })).toEqual(["name", "email", "taxId"]);
    expect(invalidFields({ ...EMPTY_VALUES, name: "Ελένη", city: "a\u0007b" })).toEqual(["city"]);
    expect(invalidFields({ ...EMPTY_VALUES, name: "Ελένη", taxId: "123456789", email: "a@b.gr" })).toEqual([]);
  });

  it("builds an edit body with the changed fields only, null for a cleared one, and nothing when nothing changed", () => {
    expect(toUpdateBody(valuesOf(base), base)).toBeNull();
    expect(toUpdateBody({ ...valuesOf(base), phone: "2331999999", city: "" }, base)).toEqual({ phone: "2331999999", city: null });
    expect(toUpdateBody({ ...valuesOf(base), email: "x@y.gr", type: "legal" }, base)).toEqual({ email: "x@y.gr", type: "legal" });
  });

  it("takes the name of the address as one line of at most 200 characters", () => {
    expect(nameFromQuery("A\tB")).toBe("A B");
    expect(nameFromQuery("x".repeat(300))).toHaveLength(200);
    expect(nameFromQuery(undefined)).toBe("");
  });

  it("proposes the Dropbox folder as Surname and the initial for a person, the first word for a company", () => {
    expect(suggestDropboxRef("Ελπίδα Νικολαΐδου", "natural")).toBe("Πελάτες/Νικολαΐδου Ε");
    expect(suggestDropboxRef("Άννα Μαρία Κάτσου", "natural")).toBe("Πελάτες/Κάτσου Α");
    expect(suggestDropboxRef("Τεχνοδομή Α.Ε.", "legal")).toBe("Πελάτες/Τεχνοδομή");
    expect(suggestDropboxRef("Νικολαΐδου", "natural")).toBe("Πελάτες/Νικολαΐδου");
    expect(suggestDropboxRef("  ", "natural")).toBe("");
  });
});
