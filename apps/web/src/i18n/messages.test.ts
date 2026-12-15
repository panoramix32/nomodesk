import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { messages } from "./messages";

// Tests run with the package directory as the working directory.
const catalogueDir = resolve(process.cwd(), "messages/el");

function keysOf(value: unknown, path = ""): string[] {
  if (typeof value !== "object" || value === null) return [path];
  return Object.entries(value).flatMap(([key, child]) => [
    ...(key.includes(".") ? [`${path}/${key} (contains a dot)`] : []),
    ...keysOf(child, path ? `${path}.${key}` : key),
  ]);
}

describe("message catalogue", () => {
  it("indexes every JSON file of messages/el exactly once", () => {
    const files = readdirSync(catalogueDir)
      .filter((name) => name.endsWith(".json"))
      .map((name) => name.replace(/\.json$/, ""))
      .sort();
    expect(Object.keys(messages).sort()).toEqual(files);
  });

  it("has the namespaces the repository map names", () => {
    expect(Object.keys(messages)).toEqual([
      "common",
      "errors",
      "auth",
      "account",
      "today",
      "register",
      "client",
      "matter",
      "timeline",
      "steps",
      "composer",
      "lookup",
      "newClient",
      "newMatter",
      "calendar",
      "finance",
      "settings",
      "privacy",
      "legal",
      "ical",
      "settingsTemplates",
      "settingsUsers",
    ]);
  });

  it("uses no dot inside a key (next-intl reads dots as nesting)", () => {
    expect(keysOf(messages).filter((key) => key.includes("contains a dot"))).toEqual([]);
  });

  it("covers every problem code of the contract", async () => {
    const { PROBLEM_CODES } = await import("@nomodesk/shared");
    const { problemKey } = await import("../lib/problems");
    for (const code of Object.values(PROBLEM_CODES)) {
      expect(messages.errors.codes, code).toHaveProperty(problemKey(code));
    }
  });
});
