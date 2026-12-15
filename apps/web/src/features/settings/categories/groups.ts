// The categories as the index lists them: groups in the order of their first category, categories in their sort order.
import type { Category } from "@nomodesk/shared";

export interface CategoryGroup {
  name: string;
  categories: Category[];
}

export function groupCategories(categories: readonly Category[]): CategoryGroup[] {
  const ordered = categories
    .map((category, index) => ({ category, index }))
    .sort((a, b) => a.category.sortOrder - b.category.sortOrder || a.index - b.index)
    .map((entry) => entry.category);
  const groups = new Map<string, CategoryGroup>();
  for (const category of ordered) {
    const group = groups.get(category.groupName);
    if (group) group.categories.push(category);
    else groups.set(category.groupName, { name: category.groupName, categories: [category] });
  }
  return Array.from(groups.values());
}
