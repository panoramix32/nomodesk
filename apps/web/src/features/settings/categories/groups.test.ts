// Builder tests of the grouping of categories.
import type { Category } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { groupCategories } from "./groups";

const category = (n: number, name: string, groupName: string, sortOrder = n): Category => ({
  id: `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`,
  name,
  groupName,
  sortOrder,
  archived: false,
  matterCount: 0,
});

describe("grouping the categories", () => {
  it("keeps the groups in the order of their first category and the categories in sort order", () => {
    const groups = groupCategories([
      category(3, "Γ", "Δεύτερη"),
      category(1, "Α", "Πρώτη"),
      category(2, "Β", "Πρώτη"),
    ]);
    expect(groups.map((g) => g.name)).toEqual(["Πρώτη", "Δεύτερη"]);
    expect(groups[0]?.categories.map((c) => c.name)).toEqual(["Α", "Β"]);
  });

  it("puts a category added last into its existing group, after the others of that group", () => {
    const groups = groupCategories([category(1, "Α", "Πρώτη"), category(2, "Γ", "Δεύτερη"), category(3, "Ναυτικό", "Πρώτη")]);
    expect(groups.map((g) => g.name)).toEqual(["Πρώτη", "Δεύτερη"]);
    expect(groups[0]?.categories.map((c) => c.name)).toEqual(["Α", "Ναυτικό"]);
  });

  it("keeps the given order for equal sort orders and returns nothing for nothing", () => {
    expect(groupCategories([category(1, "Β", "Ομάδα", 5), category(2, "Α", "Ομάδα", 5)])[0]?.categories.map((c) => c.name)).toEqual(["Β", "Α"]);
    expect(groupCategories([])).toEqual([]);
  });
});
