// Builder tests of the order of the cards.
import { CategorySchema, TemplateSchema } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { orderTemplates } from "./groups";

const guid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const category = (n: number, sortOrder: number) => CategorySchema.parse({ id: guid(n), name: `K${n}`, groupName: "G", sortOrder, archived: false, matterCount: 0 });
const template = (n: number, categoryN: number, sortOrder: number) =>
  TemplateSchema.parse({ id: guid(100 + n), categoryId: guid(categoryN), name: `T${n}`, sortOrder, reviewedAt: null, reviewedBy: null, archived: false, anchors: [], steps: [] });

describe("the order of the template cards", () => {
  it("follows the categories, then the templates of each, and leaves a template of an unlisted category last", () => {
    const categories = [category(2, 2), category(1, 1)];
    const templates = [template(1, 2, 1), template(2, 1, 2), template(3, 1, 1), template(4, 9, 1)];
    expect(orderTemplates(templates, categories).map((entry) => entry.name)).toEqual(["T3", "T2", "T1", "T4"]);
  });
});
