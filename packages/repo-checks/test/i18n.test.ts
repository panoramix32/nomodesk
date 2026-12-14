// Wave 0 acceptance test: no Greek letter in the .tsx sources of the web app (SPEC 10); the text lives in the catalogue.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findRepoRoot } from "../src/repo.js";

const GREEK_LETTER = /[Ͱ-Ͽἀ-῿]/u;

function tsxFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) found.push(...tsxFiles(full));
    else if (entry.endsWith(".tsx")) found.push(full);
  }
  return found;
}

describe("AC-I18N-1: Greek text lives in the message catalogue", () => {
  it("AC-I18N-1: no .tsx file under apps/web/src contains a Greek letter and the catalogue holds Greek", () => {
    const root = findRepoRoot();
    const sources = tsxFiles(path.join(root, "apps/web/src"));
    expect(sources.length, "there are .tsx files to scan").toBeGreaterThan(0);

    const offenders = sources
      .filter((file) => GREEK_LETTER.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(root, file).split(path.sep).join("/"));
    expect(offenders).toEqual([]);

    const catalogue = path.join(root, "apps/web/messages/el");
    const jsonFiles = readdirSync(catalogue).filter((name) => name.endsWith(".json"));
    expect(jsonFiles.length, "catalogue files").toBeGreaterThan(0);
    const greekInCatalogue = jsonFiles.some((name) => GREEK_LETTER.test(readFileSync(path.join(catalogue, name), "utf8")));
    expect(greekInCatalogue, "Greek text is in apps/web/messages/el").toBe(true);
  });
});
