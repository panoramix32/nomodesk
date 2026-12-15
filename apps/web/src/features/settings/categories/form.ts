// What a category form checks before it asks the server: the same required and length rules, so a person sees the problem
// at once. The server still decides (control characters, duplicates).
import { FIELD_LIMITS } from "@nomodesk/shared";

export const CATEGORY_NAME_MAX = FIELD_LIMITS.categoryName;

export type CategoryField = "name" | "groupName";
export const FIELD_ORDER: readonly CategoryField[] = ["name", "groupName"];

/** A catalogue key under `settings.categories.errors`. */
export type FieldProblem = "nameRequired" | "nameTooLong" | "groupRequired" | "groupTooLong";

export function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function checkName(value: string): FieldProblem | null {
  const name = cleanText(value);
  if (name === "") return "nameRequired";
  return name.length > CATEGORY_NAME_MAX ? "nameTooLong" : null;
}

export function checkGroup(value: string): FieldProblem | null {
  const group = cleanText(value);
  if (group === "") return "groupRequired";
  return group.length > CATEGORY_NAME_MAX ? "groupTooLong" : null;
}
