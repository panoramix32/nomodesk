// Wave 2 acceptance test: the web app keeps one shared query for the people list (SPEC §10), so a change to it reaches every
// screen. The sources under apps/web/src are scanned as text, tests excluded.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findRepoRoot } from "../src/repo.js";

const TEST_DIRS = new Set(["node_modules", ".next", "test", "tests", "__tests__", "__mocks__"]);

function sources(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (TEST_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) found.push(...sources(full));
    else if (/\.tsx?$/.test(entry) && !/\.(test|spec)\.tsx?$/.test(entry)) found.push(full);
  }
  return found;
}

const relative = (root: string, file: string) => path.relative(root, file).split(path.sep).join("/");

/** An array literal whose first element is the string "people": a React Query key of the people list. */
const PEOPLE_KEY = /\[\s*(?:"people"|'people'|`people`)\s*[,\]]/;
const PEOPLE_REQUEST = /request\(\s*(?:"peopleList"|'peopleList'|`peopleList`)/;

describe("AC-UX-6: one query for the people list", () => {
  it("AC-UX-6: exactly one file under apps/web/src defines a query key starting with people, apps/web/src/lib/people.ts", () => {
    const root = findRepoRoot();
    const files = sources(path.join(root, "apps/web/src"));
    expect(files.length, "there are sources to scan").toBeGreaterThan(0);
    const definers = files.filter((file) => PEOPLE_KEY.test(readFileSync(file, "utf8"))).map((file) => relative(root, file));
    expect(definers).toEqual(["apps/web/src/lib/people.ts"]);
  });

  it("AC-UX-6: no file under apps/web/src/features requests peopleList itself", () => {
    const root = findRepoRoot();
    const features = path.join(root, "apps/web/src/features");
    const callers = sources(features)
      .filter((file) => PEOPLE_REQUEST.test(readFileSync(file, "utf8")))
      .map((file) => relative(root, file));
    expect(callers).toEqual([]);
  });
});
