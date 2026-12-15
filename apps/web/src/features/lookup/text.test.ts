import { describe, expect, it } from "vitest";
import { LOOKUP_MAX_LENGTH, cleanLookupText, lookupParam } from "./text";

describe("the text of the lookup box", () => {
  it("drops tab, newline and other control characters, which the API answers with 400", () => {
    expect(cleanLookupText("a\tb\nc\u0000d\u007fe\u0085f")).toBe("abcdef");
    expect(cleanLookupText("a b c")).toBe("abc");
  });

  it("drops a lone surrogate and keeps a whole astral character", () => {
    expect(cleanLookupText("x\ud800y")).toBe("xy");
    expect(cleanLookupText("a😀b")).toBe("a😀b");
  });

  it("keeps the spaces the person is typing and cuts at 100 characters", () => {
    expect(cleanLookupText("βορ ")).toBe("βορ ");
    expect(cleanLookupText("x".repeat(150))).toHaveLength(LOOKUP_MAX_LENGTH);
  });

  it("sends the text without the spaces around it, and nothing for a blank box", () => {
    expect(lookupParam("  βορ  ")).toBe("βορ");
    expect(lookupParam("   \t ")).toBe("");
  });
});
