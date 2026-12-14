import { describe, expect, it } from "vitest";
import { isPossibleDuplicate, matchesQuery, normalizeGreek } from "./text.js";

describe("Greek normalisation", () => {
  it("drops accents, case and final sigma", () => {
    const name = normalizeGreek("Κωνσταντίνος Ραφαηλίδης");
    expect(name).toBe("κωνσταντινοσ ραφαηλιδησ");
    for (const query of ["ραφαηλιδησ", "ΡΑΦΑΗΛΙΔΗΣ", "Ραφαηλίδης", "ραφαηλίδης"]) {
      expect(name.includes(normalizeGreek(query))).toBe(true);
    }
  });

  it("handles dialytika with tonos", () => {
    expect(normalizeGreek("ΐ ΰ Ϊ Ϋ ϊ ϋ")).toBe("ι υ ι υ ι υ");
    expect(normalizeGreek("Νικολαΐδου")).toBe("νικολαιδου");
    expect(normalizeGreek("Μαΐου")).toBe("μαιου");
  });

  it("lower-cases Latin text and collapses whitespace", () => {
    expect(normalizeGreek("  Nordwind   GmbH ")).toBe("nordwind gmbh");
    expect(normalizeGreek("Φ-2026/033")).toBe("φ-2026/033");
  });

  it("matches a query against several fields", () => {
    expect(matchesQuery("βορ", "ΒΟΡΤΥΠ Α.Ε.", null)).toBe(true);
    expect(matchesQuery("033", "Φ-2026/033")).toBe(true);
    expect(matchesQuery("ζερβ", "ΒΟΡΤΥΠ", undefined)).toBe(false);
    expect(matchesQuery("  ", "anything")).toBe(true);
  });
});

describe("possible duplicate clients", () => {
  const rafailidis = { name: "Κωνσταντίνος Ραφαηλίδης", shortName: "Ραφαηλίδης" };
  const vortyp = { name: "Βορειοελλαδική Τυποποιητική Α.Ε.", shortName: "ΒΟΡΤΥΠ" };

  it("matches a word prefix of the name or a substring of the short name", () => {
    expect(isPossibleDuplicate("ραφαηλιδησ κων", rafailidis)).toBe(true);
    expect(isPossibleDuplicate("Ραφαηλίδης Κων", rafailidis)).toBe(true);
    expect(isPossibleDuplicate("ΒΟΡΤ", vortyp)).toBe(true);
    expect(isPossibleDuplicate("Ζερβός", rafailidis)).toBe(false);
  });

  it("needs at least four normalised characters", () => {
    expect(isPossibleDuplicate("ραφ", rafailidis)).toBe(false);
    expect(isPossibleDuplicate("ραφα", rafailidis)).toBe(true);
  });
});
