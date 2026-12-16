// Legal categories and procedure templates, read side (SPEC §3, §4.4, §5).
import { z } from "zod";
import { Id, Instant, OffsetUnit, OwnerMode } from "./common.js";

export const CategorySchema = z.object({
  id: Id,
  name: z.string(),
  groupName: z.string(),
  sortOrder: z.number().int(),
  archived: z.boolean(),
  /** Matters of the practice in the category, active and archived together (SPEC §5.5); 0 for a new category. */
  matterCount: z.number().int().min(0),
});
export type Category = z.infer<typeof CategorySchema>;

/** Active categories, for pickers and the register index. */
export const CategoryListResponse = z.object({
  categories: z.array(CategorySchema),
});
export type CategoryListResponse = z.infer<typeof CategoryListResponse>;

export const TemplateAnchorSchema = z.object({
  id: Id,
  label: z.string(),
  sortOrder: z.number().int(),
});
export type TemplateAnchor = z.infer<typeof TemplateAnchorSchema>;

export const TemplateStepSchema = z.object({
  id: Id,
  position: z.number().int().min(1),
  title: z.string(),
  howNote: z.string().nullable(),
  /** Named date the step hangs on; null = the opening date. */
  anchorId: Id.nullable(),
  /** Label of that named date (null = the opening date), so a preview can say "συμπληρώστε «…»". */
  anchorLabel: z.string().nullable(),
  offsetValue: z.number().int().min(0),
  offsetUnit: OffsetUnit,
  ownerMode: OwnerMode,
  ownerPersonId: Id.nullable(),
  isDeadline: z.boolean(),
});
export type TemplateStep = z.infer<typeof TemplateStepSchema>;

export const TemplateSchema = z.object({
  id: Id,
  categoryId: Id,
  name: z.string(),
  sortOrder: z.number().int(),
  /** Null until a lawyer of the office marks it reviewed; any later step edit clears it. */
  reviewedAt: Instant.nullable(),
  reviewedBy: Id.nullable(),
  archived: z.boolean(),
  anchors: z.array(TemplateAnchorSchema),
  steps: z.array(TemplateStepSchema),
});
export type Template = z.infer<typeof TemplateSchema>;

export const TemplateListQuery = z.strictObject({
  categoryId: Id.optional(),
});
export type TemplateListQuery = z.infer<typeof TemplateListQuery>;

/** Active templates with their named dates and steps. */
export const TemplateListResponse = z.object({
  templates: z.array(TemplateSchema),
});
export type TemplateListResponse = z.infer<typeof TemplateListResponse>;

