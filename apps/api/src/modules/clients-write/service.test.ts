// Unit tests of the client write rules: short name derivation, what a create stores, what an edit changes, the hint.
import { normalizeGreek } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import {
  buildDuplicates,
  buildNewClient,
  buildPatch,
  deriveShortName,
  duplicateWords,
  filledFields,
  tidyName,
  type ClientValues,
} from "./service.js";

const stored: ClientValues = {
  name: "Κωνσταντίνος Ραφαηλίδης",
  shortName: "Ραφαηλίδης",
  type: "natural",
  taxId: null,
  city: "Θεσσαλονίκη",
  contactName: null,
  phone: "2310 111 222",
  email: null,
  dropboxRef: null,
  clientSince: 2020,
};

describe("deriveShortName", () => {
  it("takes the last word of a natural person and the first word of anything else", () => {
    expect(deriveShortName("Ελπίδα Νικολαΐδου", "natural")).toBe("Νικολαΐδου");
    expect(deriveShortName("Βορειοελλαδική Τυποποίηση Τροφίμων Α.Ε.", "legal")).toBe("Βορειοελλαδική");
    expect(deriveShortName("Nordwind Logistics GmbH", "foreign_legal")).toBe("Nordwind");
  });

  it("reads a joint client like a natural person, and a one-word name as itself", () => {
    expect(deriveShortName("Χαράλαμπος και Ειρήνη Κουτσογιάννη", "natural_joint")).toBe("Κουτσογιάννη");
    expect(deriveShortName("Ραφαηλίδης", "natural")).toBe("Ραφαηλίδης");
  });

  it("cuts a very long word at 60 characters, between code points", () => {
    expect(Array.from(deriveShortName(`${"😀".repeat(80)} Α.Ε.`, "legal")).length).toBe(60);
  });
});

describe("buildNewClient", () => {
  it("makes a natural person of a name alone: tidy name, search column, derived short name, business year", () => {
    const values = buildNewClient({ name: "  Ελπίδα   Νικολαΐδου " }, 2026);
    expect(values).toMatchObject({ name: "Ελπίδα Νικολαΐδου", type: "natural", shortName: "Νικολαΐδου", clientSince: 2026 });
    expect(values.nameSearch).toBe(normalizeGreek("Ελπίδα Νικολαΐδου"));
    expect(values.taxId).toBeNull();
  });

  it("keeps a short name that is given, derives one from a blank one, and lets clientSince be cleared", () => {
    expect(buildNewClient({ name: "Ελπίδα Νικολαΐδου", shortName: "Ελπίδα" }, 2026).shortName).toBe("Ελπίδα");
    expect(buildNewClient({ name: "Ελπίδα Νικολαΐδου", shortName: "  " }, 2026).shortName).toBe("Νικολαΐδου");
    expect(buildNewClient({ name: "Α", clientSince: null }, 2026).clientSince).toBeNull();
    expect(buildNewClient({ name: "Α", clientSince: 2019 }, 2026).clientSince).toBe(2019);
  });

  it("collapses the white space of a given short name like the name", () => {
    expect(buildNewClient({ name: "Α", shortName: " Ιατρ.   Κέντρο " }, 2026).shortName).toBe("Ιατρ. Κέντρο");
    expect(buildPatch(stored, { shortName: "Ραφαηλίδης   Κ" }).set).toEqual({ shortName: "Ραφαηλίδης Κ" });
  });

  it("turns empty optional texts into null and lists the fields that have a value", () => {
    const values = buildNewClient({ name: "Εταιρεία Α.Ε.", type: "legal", city: " ", phone: "2310" }, 2026);
    expect(values.city).toBeNull();
    expect(filledFields(values)).toEqual(["name", "shortName", "type", "phone", "clientSince"]);
  });
});

describe("buildPatch", () => {
  it("changes and lists only the fields that differ from what is stored", () => {
    const patch = buildPatch(stored, { phone: "2310 999 000", city: "Θεσσαλονίκη", email: null });
    expect(patch.fields).toEqual(["phone"]);
    expect(patch.set).toEqual({ phone: "2310 999 000" });
  });

  it("is empty when nothing differs, also for a blank text over a null", () => {
    expect(buildPatch(stored, {}).fields).toEqual([]);
    expect(buildPatch(stored, { contactName: "  ", phone: "2310 111 222" }).fields).toEqual([]);
  });

  it("clears a field with null and rewrites the search column on every name change, and only then", () => {
    const cleared = buildPatch(stored, { phone: null });
    expect(cleared.set).toEqual({ phone: null });
    const renamed = buildPatch(stored, { name: "  Κωνσταντίνος  Ραφαηλίδης-Παπά " });
    expect(renamed.fields).toEqual(["name"]);
    expect(renamed.set).toEqual({ name: "Κωνσταντίνος Ραφαηλίδης-Παπά", nameSearch: normalizeGreek("Κωνσταντίνος Ραφαηλίδης-Παπά") });
    expect(buildPatch(stored, { name: tidyName(stored.name) }).set).toEqual({});
  });
});

describe("the duplicate hint", () => {
  const candidates = [
    { id: "1", name: "Κωνσταντίνος Ραφαηλίδης", shortName: "Ραφαηλίδης", city: null, matterCount: 3 },
    { id: "2", name: "Ραφαηλίδου Μαρία", shortName: null, city: null, matterCount: 0 },
    { id: "3", name: "Εταιρεία Χ", shortName: "ΒΟΡΤΥΠ", city: null, matterCount: 1 },
  ];

  it("applies the rule of the spec and shows at most three, in name order", () => {
    expect(buildDuplicates("ραφαηλιδησ κων", candidates).clients.map((c) => c.id)).toEqual(["1"]);
    expect(buildDuplicates("ΒΟΡΤ", candidates).clients.map((c) => c.id)).toEqual(["3"]);
    expect(buildDuplicates("ραφαηλι", candidates).clients.map((c) => c.id)).toEqual(["1", "2"]);
    const many = Array.from({ length: 6 }, (_, n) => ({ id: String(n), name: `Δοκιμή ${n}`, shortName: null, city: null, matterCount: 0 }));
    expect(buildDuplicates("δοκιμη", many).clients).toHaveLength(3);
  });

  it("is empty below four normalised characters", () => {
    expect(buildDuplicates("ραφ", candidates).clients).toEqual([]);
  });

  it("looks at the words of a query that can start a word: four characters or more, ten at most", () => {
    expect(duplicateWords("ραφαηλιδησ κων α β")).toEqual(["ραφαηλιδησ"]);
    expect(duplicateWords(Array.from({ length: 15 }, (_, n) => `λεξη${n}`).join(" "))).toHaveLength(10);
  });
});
