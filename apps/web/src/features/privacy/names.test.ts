import { describe, expect, it } from "vitest";
import { confirmValue, matchesClientName } from "./names";

const NAME = "Ιατρικό Κέντρο Ι.Κ.Ε.";

describe("typed client name", () => {
  it("matches only the exact name, dots and case included", () => {
    expect(matchesClientName(NAME, NAME)).toBe(true);
    expect(matchesClientName(NAME.slice(0, -1), NAME)).toBe(false);
    expect(matchesClientName(NAME.toLocaleLowerCase("el-GR"), NAME)).toBe(false);
    expect(matchesClientName(NAME.replace(" ", "  "), NAME)).toBe(false);
  });

  it("trims what was pasted with surrounding white space", () => {
    expect(matchesClientName(`  ${NAME}\t\n`, NAME)).toBe(true);
    expect(confirmValue(` ${NAME} `)).toBe(NAME);
  });

  it("compares after NFC normalisation, as the API does", () => {
    const decomposed = NAME.normalize("NFD");
    expect(decomposed).not.toBe(NAME);
    expect(matchesClientName(decomposed, NAME)).toBe(true);
    expect(matchesClientName(NAME, decomposed)).toBe(true);
  });

  it("never matches an empty text or a shortcut word", () => {
    expect(matchesClientName("", "")).toBe(false);
    expect(matchesClientName("   ", NAME)).toBe(false);
    expect(matchesClientName("DELETE", NAME)).toBe(false);
  });
});
