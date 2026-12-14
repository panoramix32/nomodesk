// Wave 0 acceptance test of the route table of @nomodesk/shared against the SPEC 5 table. The expected rows are read
// from the spec itself, so the test cannot drift from it.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { routes } from "@nomodesk/shared";

const here = path.dirname(fileURLToPath(import.meta.url));
const SPEC = path.resolve(here, "../../../../.forge/spec/SPEC.md");

interface SpecRow {
  method: string;
  path: string;
  auth: string;
}

/** Rows of the "API contract" table: | `GET /health` | public | ... */
function specRows(): SpecRow[] {
  const text = readFileSync(SPEC, "utf8");
  const start = text.indexOf("| Method and path |");
  const end = text.indexOf("**Route keys**");
  expect(start, "route table found in SPEC").toBeGreaterThan(-1);
  expect(end, "route keys paragraph found in SPEC").toBeGreaterThan(start);
  const rows: SpecRow[] = [];
  for (const line of text.slice(start, end).split("\n")) {
    const match = /^\|\s*\x60(GET|POST|PUT|PATCH|DELETE) (\/[^\x60]*)\x60\s*\|\s*(public|user|admin)\b/.exec(line);
    if (match) rows.push({ method: match[1] as string, path: match[2] as string, auth: match[3] as string });
  }
  return rows;
}

function specRouteKeys(): string[] {
  const text = readFileSync(SPEC, "utf8");
  const line = text.split("\n").find((l) => l.startsWith("**Route keys**")) ?? "";
  return [...line.matchAll(/\x60([A-Za-z]+)\x60/g)].map((m) => m[1] as string).filter((k) => k !== "routes");
}

describe("AC-CONTRACT-1: the route table", () => {
  it("AC-CONTRACT-1: every entry is well formed, entries are unique and every spec row except /auth is present", () => {
    const entries = Object.values(routes) as Array<{
      method: string;
      path: string;
      auth: string;
      response: { safeParse?: unknown };
    }>;
    expect(entries.length).toBeGreaterThan(0);

    for (const entry of entries) {
      const name = `${entry.method} ${entry.path}`;
      expect(["GET", "POST", "PUT", "PATCH", "DELETE"], `${name}: method`).toContain(entry.method);
      expect(entry.path.startsWith("/"), `${name}: path`).toBe(true);
      expect(["public", "user", "admin"], `${name}: auth level`).toContain(entry.auth);
      expect(typeof entry.response?.safeParse, `${name}: response schema`).toBe("function");
    }

    const seen = entries.map((e) => `${e.method} ${e.path}`);
    expect(new Set(seen).size, "no two entries share method and path").toBe(seen.length);

    const expected = specRows().filter((row) => !row.path.startsWith("/auth/"));
    expect(specRows().length - expected.length, "six /auth rows in the spec").toBe(6);
    expect(expected.length).toBeGreaterThan(50);
    for (const row of expected) {
      const entry = entries.find((e) => e.method === row.method && e.path === row.path);
      expect(entry, `${row.method} ${row.path} is in the table`).toBeDefined();
      expect(entry?.auth, `${row.method} ${row.path} auth level`).toBe(row.auth);
    }
    expect(seen.filter((s) => s.split(" ")[1]?.startsWith("/auth/")), "no /auth entries").toEqual([]);
    expect(entries.length, "no entry beyond the spec table").toBe(expected.length);

    expect(Object.keys(routes).sort(), "route keys of the spec").toEqual(specRouteKeys().sort());
  });
});
