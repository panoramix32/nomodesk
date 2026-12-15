// The rules of the new-matter form that need no React: grouping the taxonomy, which templates a category offers, the title
// the form proposes and when a title still needs the user's words.
import type { Category, Template } from "@nomodesk/shared";

export interface CategoryGroup {
  name: string;
  categories: Category[];
}

/** Active categories grouped by their group name, groups and categories in the order of the answer. */
export function groupCategories(categories: readonly Category[]): CategoryGroup[] {
  const groups: CategoryGroup[] = [];
  for (const category of categories) {
    if (category.archived) continue;
    const group = groups.find((candidate) => candidate.name === category.groupName);
    if (group) group.categories.push(category);
    else groups.push({ name: category.groupName, categories: [category] });
  }
  return groups;
}

/** The templates a category offers: not archived, in the order of the answer. An archived-only category offers none. */
export function templatesOfCategory(templates: readonly Template[], categoryId: string): Template[] {
  return templates.filter((template) => template.categoryId === categoryId && !template.archived);
}

const DASH_AT_END = /[—-]\s*$/;
const SEPARATOR = " — ";

/** The title the form proposes for a template: its name and a dash, for the user to finish. */
export function proposedTitle(templateName: string | null): string {
  return templateName ? `${templateName}${SEPARATOR}` : "";
}

/**
 * The title after the template changed: an empty title, or one that is still the proposal for the previous template, takes
 * the proposal for the new one; anything the user wrote stays.
 */
export function titleAfterTemplateChange(title: string, from: string | null, to: string | null): string {
  const untouched = title.trim() === "" || title === proposedTitle(from);
  return untouched ? proposedTitle(to) : title;
}

/** A title that is empty or still ends in the proposal's dash has not been finished by the user. */
export function titleNeedsWords(title: string): boolean {
  const trimmed = title.trim();
  return trimmed === "" || DASH_AT_END.test(trimmed);
}
