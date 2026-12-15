// The order of the cards: by the order of the categories, then by the order of the templates inside a category; a template
// whose category is not on the list (archived since) goes last, in its own order.
import type { Category, Template } from "@nomodesk/shared";

export function orderTemplates(templates: readonly Template[], categories: readonly Category[]): Template[] {
  const rank = new Map(categories.map((category) => [category.id, category.sortOrder]));
  return [...templates].sort((a, b) => {
    const left = rank.get(a.categoryId) ?? Number.MAX_SAFE_INTEGER;
    const right = rank.get(b.categoryId) ?? Number.MAX_SAFE_INTEGER;
    if (left !== right) return left - right;
    if (a.categoryId !== b.categoryId) return a.categoryId.localeCompare(b.categoryId);
    return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "el");
  });
}
