// Builder tests of the new-matter form rules: grouping, which templates a category offers, the proposed title.
import type { Category, Template } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { groupCategories, proposedTitle, templatesOfCategory, titleAfterTemplateChange, titleNeedsWords } from "./model";

const category = (id: string, groupName: string, archived = false): Category => ({ id, name: `cat ${id}`, groupName, sortOrder: 1, archived, matterCount: 0 });
const template = (id: string, categoryId: string, archived = false): Template => ({
  id,
  categoryId,
  name: `tpl ${id}`,
  sortOrder: 1,
  reviewedAt: null,
  reviewedBy: null,
  archived,
  anchors: [],
  steps: [],
});

describe("groupCategories", () => {
  it("groups by group name in the order of the answer and leaves out archived categories", () => {
    const groups = groupCategories([category("a", "G1"), category("b", "G2"), category("c", "G1"), category("d", "G2", true)]);
    expect(groups.map((g) => [g.name, g.categories.map((c) => c.id)])).toEqual([
      ["G1", ["a", "c"]],
      ["G2", ["b"]],
    ]);
  });
});

describe("templatesOfCategory", () => {
  it("offers the not archived templates of the category in the order of the answer", () => {
    const list = [template("t1", "a"), template("t2", "b"), template("t3", "a", true), template("t4", "a")];
    expect(templatesOfCategory(list, "a").map((t) => t.id)).toEqual(["t1", "t4"]);
  });

  it("offers nothing for a category whose only template is archived", () => {
    expect(templatesOfCategory([template("t1", "a", true)], "a")).toEqual([]);
  });
});

describe("the proposed title", () => {
  it("is the template name and a dash, or nothing without a template", () => {
    expect(proposedTitle("Name")).toBe("Name — ");
    expect(proposedTitle(null)).toBe("");
  });

  it("follows a template change only while the title is still the proposal", () => {
    expect(titleAfterTemplateChange("A — ", "A", "B")).toBe("B — ");
    expect(titleAfterTemplateChange("", null, "B")).toBe("B — ");
    expect(titleAfterTemplateChange("A — field", "A", "B")).toBe("A — field");
    expect(titleAfterTemplateChange("A — ", "A", null)).toBe("");
  });

  it("still needs words while it is empty or ends in the dash", () => {
    expect(titleNeedsWords("")).toBe(true);
    expect(titleNeedsWords("   ")).toBe(true);
    expect(titleNeedsWords("A — ")).toBe(true);
    expect(titleNeedsWords("A -")).toBe(true);
    expect(titleNeedsWords("A — farm")).toBe(false);
  });
});
