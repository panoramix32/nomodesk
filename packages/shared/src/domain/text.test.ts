import { describe, expect, it } from "vitest";
import {
  compareCodePoints,
  compareNameKeys,
  compareNamesGreekFirst,
  isPossibleDuplicate,
  matchesQuery,
  nameSortKey,
  normalizeGreek,
  sortByNameGreekFirst,
} from "./text.js";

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

describe("name order, Greek first", () => {
  it("puts Greek names before Latin ones and names starting with a digit or symbol last", () => {
    const names = ["#hash", "Zeta", "Άλφα", "beta", "12 Δρόμοι", "Ωμέγα", ""];
    expect([...names].sort(compareNamesGreekFirst)).toEqual(["Άλφα", "Ωμέγα", "beta", "Zeta", "", "#hash", "12 Δρόμοι"]);
  });

  it("ignores case, accents and final sigma inside a script and keeps the written form as the last tie-break", () => {
    expect(compareNamesGreekFirst("Σοφίας", "σοφιασ")).toBeLessThan(0);
    expect(compareNamesGreekFirst("σοφιασ", "Σοφίας")).toBeGreaterThan(0);
    expect(compareNamesGreekFirst("Έβα", "Εύα")).toBeLessThan(0);
    expect(compareNamesGreekFirst("Ana  Maria", "ana maria")).toBeLessThan(0);
    expect(compareNamesGreekFirst("Ίδιο", "Ίδιο")).toBe(0);
  });

  it("is a total order: sorting any permutation gives the same result", () => {
    const names = ["Ναυτιλιακή", "ναυτιλιακη", "Nautilus", "nautilus", "Ναυτίλος", "3Δ", "Άγγελος", "αγγελοσ"];
    const expected = [...names].sort(compareNamesGreekFirst);
    for (let shift = 1; shift < names.length; shift += 1) {
      const rotated = [...names.slice(shift), ...names.slice(0, shift)].reverse();
      expect(rotated.sort(compareNamesGreekFirst)).toEqual(expected);
    }
  });
});

describe("name sort keys", () => {
  it("compare exactly as the comparator does", () => {
    const names = ["Ναυτιλιακή", "ναυτιλιακη", "Nautilus", "3Δ", "Άγγελος", "αγγελοσ", ""];
    for (const a of names) {
      for (const b of names) {
        expect(Math.sign(compareNameKeys(nameSortKey(a), nameSortKey(b))), `${a} against ${b}`).toBe(Math.sign(compareNamesGreekFirst(a, b)));
      }
    }
  });

  it("sort a list once by name, ties by id, without changing the input", () => {
    const items = [
      { id: "c", name: "Nordwind" }, { id: "b", name: "Βήτα" }, { id: "a", name: "Βήτα" }, { id: "d", name: "άλφα" }, { id: "e", name: "#1" },
    ];
    const copy = [...items];
    expect(sortByNameGreekFirst(items).map((i) => i.id)).toEqual(["d", "a", "b", "c", "e"]);
    expect(items).toEqual(copy);
  });

  it("normalise each name once, not on every comparison", () => {
    let reads = 0;
    const items = Array.from({ length: 64 }, (_, i) => {
      const item = { id: String(i).padStart(3, "0"), _name: `Όνομα ${(i * 37) % 64}` };
      return Object.defineProperty(item, "name", { get: () => ((reads += 1), item._name), enumerable: true }) as typeof item & { name: string };
    });
    sortByNameGreekFirst(items);
    expect(reads).toBe(items.length);
  });
});

describe("code point comparison", () => {
  it("orders by code point, so an astral character sorts after every BMP character", () => {
    expect("\u{1F600}" < "\uFF21").toBe(true); // UTF-16 code units disagree
    expect(compareCodePoints("\u{1F600}", "\uFF21")).toBe(1);
    expect(compareCodePoints("\uFF21", "\u{1F600}")).toBe(-1);
  });

  it("puts a prefix first and answers 0 for equal texts", () => {
    expect(compareCodePoints("αβ", "αβγ")).toBe(-1);
    expect(compareCodePoints("αβγ", "αβ")).toBe(1);
    expect(compareCodePoints("", "")).toBe(0);
    expect(compareCodePoints("x\u{1F600}", "x\u{1F600}")).toBe(0);
  });
});
