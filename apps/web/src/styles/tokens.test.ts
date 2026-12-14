// Tests of the generated design-token stylesheets (packages/ui-tokens has no test runner of its own, so the generator
// is exercised from here, against the tokens.json of record).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { generateThemeCss, generateTokensCss, kebab } from "../../../../packages/ui-tokens/src/generate.mjs";

// Tests run with the package directory (apps/web) as the working directory.
const readJson = (path: string) => JSON.parse(readFileSync(resolve(process.cwd(), path), "utf8"));
const tokens = readJson("../../packages/ui-tokens/tokens.json");
const selected = readJson("../../.forge/design/web/selected/tokens.json");

describe("generated token stylesheets", () => {
  const css: string = generateTokensCss(tokens);
  const theme: string = generateThemeCss(tokens);

  it("keeps the copy of the tokens identical to the selected design", () => {
    expect(tokens).toEqual(selected);
  });

  it("declares the palette as CSS variables", () => {
    expect(css).toContain("--color-paper: #FAF8F3;");
    expect(css).toContain("--color-ink: #1D1B18;");
    expect(css).toContain("--color-ox: #8A2432;");
    expect(css).toContain("--color-rule-strong: #B9AE99;");
    expect(css).toContain("--color-on-ink-2: #D9D2C3;");
  });

  it("declares fonts, radii and spacing", () => {
    expect(css).toMatch(/--font-serif: Georgia,/);
    expect(css).toMatch(/--font-sans: -apple-system,/);
    expect(css).toContain("--radius-md: 4px;");
    expect(css).toContain("--space-4: 16px;");
  });

  it("is light only", () => {
    for (const sheet of [css, theme]) {
      expect(sheet).not.toMatch(/prefers-color-scheme/);
      expect(sheet).not.toContain("#1A1815"); // the dark paper
    }
  });

  it("emits the same values as a Tailwind theme block", () => {
    expect(theme).toMatch(/^@theme static \{/m);
    expect(theme).toContain("--color-ox: #8A2432;");
    expect(theme).toContain("--spacing: 4px;");
  });

  it("turns token names into kebab-case variable names", () => {
    expect(kebab("ruleStrong")).toBe("rule-strong");
    expect(kebab("ink2")).toBe("ink-2");
    expect(kebab("onInk2")).toBe("on-ink-2");
  });
});
