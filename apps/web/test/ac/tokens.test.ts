// Wave 0 acceptance: the generated design-token stylesheet of packages/ui-tokens (light only, three named colours).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const stylesheet = (name: string): string =>
  readFileSync(resolve(import.meta.dirname, "../../../../packages/ui-tokens/dist", name), "utf8");

function declared(css: string, property: string): string | undefined {
  const match = new RegExp(`${property}\\s*:\\s*([^;}\\s]+)`, "i").exec(css);
  return match?.[1]?.toUpperCase();
}

describe("AC-UI-1: generated ui-tokens stylesheet", () => {
  it("AC-UI-1: paper, ink and ox hold the Folio values and no dark scheme block exists", () => {
    for (const file of ["tokens.css", "theme.css"]) {
      const css = stylesheet(file);
      expect(declared(css, "--color-paper"), `${file} paper`).toBe("#FAF8F3");
      expect(declared(css, "--color-ink"), `${file} ink`).toBe("#1D1B18");
      expect(declared(css, "--color-ox"), `${file} ox`).toBe("#8A2432");
      expect(css).not.toMatch(/prefers-color-scheme\s*:\s*dark/i);
    }
  });
});
