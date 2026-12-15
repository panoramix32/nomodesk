// Builder tests of the sections of the index.
import { describe, expect, it } from "vitest";
import { currentSection, visibleSections } from "./sections";

describe("the sections of the index", () => {
  it("offers the access log to an administrator only, and nothing admin-only while the role is unknown", () => {
    expect(visibleSections(true).map((s) => s.key)).toEqual(["categories", "templates", "users", "audit"]);
    expect(visibleSections(false).map((s) => s.key)).toEqual(["categories", "templates", "users"]);
    expect(visibleSections(undefined).map((s) => s.key)).toEqual(["categories", "templates", "users"]);
  });

  it("finds the current section by path, also below it, and none elsewhere", () => {
    expect(currentSection("/settings/categories")).toBe("categories");
    expect(currentSection("/settings/users/anything")).toBe("users");
    expect(currentSection("/settings")).toBeNull();
    expect(currentSection("/settings/categoriesx")).toBeNull();
    expect(currentSection(null)).toBeNull();
  });
});
