// Unit tests of the search text helpers: the LIKE escaping, the normalised query and the SQL fold table.
import { normalizeGreek } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { assertSingleLineText, containsPattern, escapeLike, FOLD_FROM, FOLD_TO, prefixPattern, searchQuery, textFault } from "./text.js";

/** What `translate(lower(x), FOLD_FROM, FOLD_TO)` does in a database whose `lower()` only knows ASCII (ctype C). */
function foldLikeSql(text: string): string {
  const lower = text.replace(/[A-Z]/g, (ch) => ch.toLowerCase());
  return Array.from(lower, (ch) => {
    const at = FOLD_FROM.indexOf(ch);
    return at === -1 ? ch : (FOLD_TO[at] as string);
  }).join("");
}

describe("escapeLike", () => {
  it("escapes the wildcards and the escape character, so typed text is text", () => {
    expect(escapeLike("100%")).toBe("100!%");
    expect(escapeLike("a_b")).toBe("a!_b");
    expect(escapeLike("wow!")).toBe("wow!!");
    expect(escapeLike("%_!")).toBe("!%!_!!");
    expect(escapeLike("πελάτης")).toBe("πελάτης");
  });

  it("builds the contains and the prefix pattern around the escaped text", () => {
    expect(containsPattern("5%_")).toBe("%5!%!_%");
    expect(prefixPattern("5%_")).toBe("5!%!_%");
  });
});

describe("searchQuery", () => {
  it("normalises like normalizeGreek: case, accents, final sigma and white space", () => {
    expect(searchQuery("  Ραφαηλίδης   ΚΩΝ ")).toBe("ραφαηλιδησ κων");
    expect(searchQuery("ΒΟΡΤ")).toBe(normalizeGreek("ΒΟΡΤ"));
  });

  it("is empty for a blank text", () => {
    expect(searchQuery("   ")).toBe("");
  });
});

describe("the SQL fold table", () => {
  it("has one replacement for each letter it replaces", () => {
    expect(Array.from(FOLD_TO).length).toBe(Array.from(FOLD_FROM).length);
  });

  it("agrees with normalizeGreek on every letter of the Greek block and on ASCII", () => {
    const letters: string[] = [];
    // U+0387 (ano teleia) is punctuation that NFD turns into U+00B7; no name, code or category holds it.
    for (let cp = 0x0386; cp <= 0x03ce; cp += 1) if (cp !== 0x0387) letters.push(String.fromCharCode(cp));
    for (let cp = 0x20; cp < 0x7f; cp += 1) letters.push(String.fromCharCode(cp));
    for (const letter of letters) {
      if (letter === " ") continue;
      expect(foldLikeSql(letter), `U+${letter.codePointAt(0)?.toString(16)}`).toBe(normalizeGreek(letter));
    }
  });

  it("folds whole words like normalizeGreek", () => {
    for (const word of ["ΒΟΡΤΥΠ", "Ιατρ. Κέντρο Καλαμαριάς", "Φ-2026/033", "ΤΕΧΝΟΔΟΜΗ ΒΟΡΕΙΟΥ", "Ελαιουργική", "Nordwind GmbH", "ΎΫ ΐ ΰ ς"]) {
      expect(foldLikeSql(word), word).toBe(normalizeGreek(word));
    }
  });
});

describe("textFault and assertSingleLineText", () => {
  it("finds control characters, DEL and lone surrogates, and accepts ordinary and astral text", () => {
    expect(textFault("a\u0000b")).toBe("control-character");
    expect(textFault("a\tb")).toBe("control-character");
    expect(textFault("a\nb")).toBe("control-character");
    expect(textFault("a\u007fb")).toBe("control-character");
    expect(textFault("a\ud800b")).toBe("encoding");
    expect(textFault("a\udc00")).toBe("encoding");
    expect(textFault("Ελπίδα Νικολαΐδου 😀")).toBeNull();
    expect(textFault("")).toBeNull();
  });

  it("throws a 400 validation problem that names the fields and never holds a value", () => {
    let thrown: unknown;
    try {
      assertSingleLineText({ name: "μυστικό\u0000", city: "Βέροια", phone: "1\ud800" });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ status: 400, code: "validation.failed" });
    const extra = (thrown as { extra: { errors: unknown } }).extra;
    expect(extra.errors).toEqual([
      { path: "name", code: "control-character" },
      { path: "phone", code: "encoding" },
    ]);
    expect(JSON.stringify(extra)).not.toContain("μυστικό");
  });

  it("skips absent, null and non-text values", () => {
    expect(() => assertSingleLineText({ a: undefined, b: null, c: 5, d: "ok" })).not.toThrow();
  });
});
