import { describe, expect, it } from "vitest";
import { excerpt, NOTE_EXCERPT_MAX } from "./text.js";

const count = (text: string) => [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].length;

describe("note excerpt", () => {
  it("returns a text that fits unchanged", () => {
    expect(excerpt("Τηλ. με τον πελάτη.")).toBe("Τηλ. με τον πελάτη.");
    expect(excerpt("α".repeat(NOTE_EXCERPT_MAX))).toBe("α".repeat(NOTE_EXCERPT_MAX));
    expect(excerpt("")).toBe("");
  });

  it("cuts a long text to the limit, ellipsis included", () => {
    const out = excerpt("β".repeat(NOTE_EXCERPT_MAX + 30));
    expect(count(out)).toBe(NOTE_EXCERPT_MAX);
    expect(out.endsWith("…")).toBe(true);
    expect(out.slice(0, -1)).toBe("β".repeat(NOTE_EXCERPT_MAX - 1));
  });

  it("never splits a surrogate pair", () => {
    // Every character is an astral emoji (two UTF-16 units): a cut by code unit would leave a lone surrogate.
    const out = excerpt("😀".repeat(20), 7);
    expect(out).toBe(`${"😀".repeat(6)}…`);
    expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
  });

  it("keeps a letter together with its combining accent and an emoji sequence whole", () => {
    const decomposed = "ά".normalize("NFD"); // α + combining acute: one character, two code points
    expect(excerpt(decomposed.repeat(10), 4)).toBe(`${decomposed.repeat(3)}…`);
    const family = "👩‍👩‍👧";
    expect(excerpt(`${family}${family}${family}`, 2)).toBe(`${family}…`);
  });

  it("counts characters rather than UTF-16 units when deciding whether a text fits", () => {
    const text = "😀".repeat(5); // 10 UTF-16 units, 5 characters
    expect(excerpt(text, 5)).toBe(text);
  });

  it("drops whitespace before the ellipsis", () => {
    expect(excerpt("αβγ    δεζηθ", 6)).toBe("αβγ…");
  });

  it("refuses a length that is not a positive integer", () => {
    expect(() => excerpt("abc", 0)).toThrow(RangeError);
    expect(() => excerpt("abc", 1.5)).toThrow(RangeError);
  });
});
