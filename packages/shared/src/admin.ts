// Administration: categories, templates, users and external associates (SPEC §4.4, §5, §6, §6.1).
import { z } from "zod";
import { Cents, Email, FIELD_LIMITS, Id, OffsetUnit, OwnerMode, optionalText, requiredText } from "./common.js";
import { PersonSchema } from "./people.js";

export { CategorySchema, TemplateSchema } from "./taxonomy.js";
export { PersonSchema } from "./people.js";

const L = FIELD_LIMITS;

// ---------------------------------------------------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------------------------------------------------
export const CreateCategoryRequest = z.strictObject({
  name: requiredText(L.categoryName),
  groupName: requiredText(L.categoryName),
  sortOrder: z.number().int().min(0).optional(),
});
export type CreateCategoryRequest = z.infer<typeof CreateCategoryRequest>;

/** Rename, regroup, reorder or archive. An archived category leaves the pickers; matters keep showing it. */
export const UpdateCategoryRequest = z.strictObject({
  name: requiredText(L.categoryName).optional(),
  groupName: requiredText(L.categoryName).optional(),
  sortOrder: z.number().int().min(0).optional(),
  archived: z.boolean().optional(),
});
export type UpdateCategoryRequest = z.infer<typeof UpdateCategoryRequest>;

// ---------------------------------------------------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------------------------------------------------
export const TemplateAnchorInput = z.strictObject({
  label: requiredText(L.anchorLabel),
});

export const TemplateStepInput = z.strictObject({
  title: requiredText(L.stepTitle),
  howNote: optionalText(L.stepHowNote, { multiline: true }),
  /** Label of one of the template's named dates; null = the opening date. */
  anchorLabel: requiredText(L.anchorLabel).nullable().default(null),
  offsetValue: z.number().int().min(0).max(3650),
  offsetUnit: OffsetUnit,
  ownerMode: OwnerMode,
  /** Required when `ownerMode` is `person`. */
  ownerPersonId: Id.nullish(),
  isDeadline: z.boolean().default(false),
});
export type TemplateStepInput = z.input<typeof TemplateStepInput>;

/**
 * Whole template (create and replace): at most 30 steps and 5 named dates; every step's `anchorLabel` must name one
 * of the named dates. Saving a change to the steps clears the review mark.
 */
export const SaveTemplateRequest = z
  .strictObject({
    categoryId: Id,
    name: requiredText(L.templateName),
    sortOrder: z.number().int().min(0).optional(),
    anchors: z.array(TemplateAnchorInput).max(L.templateAnchors).default([]),
    steps: z.array(TemplateStepInput).max(L.templateSteps),
  })
  .superRefine((value, ctx) => {
    const labels = new Set<string>();
    value.anchors.forEach((anchor, i) => {
      if (labels.has(anchor.label)) {
        ctx.addIssue({ code: "custom", path: ["anchors", i, "label"], message: "template.duplicate-anchor" });
      }
      labels.add(anchor.label);
    });
    value.steps.forEach((step, i) => {
      if (step.anchorLabel != null && !labels.has(step.anchorLabel)) {
        ctx.addIssue({ code: "custom", path: ["steps", i, "anchorLabel"], message: "template.unknown-anchor" });
      }
      if (step.ownerMode === "person" && step.ownerPersonId == null) {
        ctx.addIssue({ code: "custom", path: ["steps", i, "ownerPersonId"], message: "template.owner-required" });
      }
    });
  });
export type SaveTemplateRequest = z.input<typeof SaveTemplateRequest>;

// ---------------------------------------------------------------------------------------------------------------------
// Users and external associates
// ---------------------------------------------------------------------------------------------------------------------
export const UserSchema = PersonSchema.extend({
  /** True while the invited user has not set a password yet. */
  invitePending: z.boolean(),
});
export type User = z.infer<typeof UserSchema>;

/** Users (active and inactive) and external associates, for Ευρετήριο › Χρήστες και αμοιβές. */
export const UserListResponse = z.object({
  users: z.array(UserSchema),
  externals: z.array(PersonSchema),
});
export type UserListResponse = z.infer<typeof UserListResponse>;

export const InviteUserRequest = z.strictObject({
  fullName: requiredText(L.personName),
  /** Derived from the name when absent. */
  initials: z.string().trim().min(1).max(L.initials).optional(),
  email: Email,
  roleTitle: optionalText(L.roleTitle),
  office: optionalText(L.office),
  defaultRateCents: Cents.default(0),
  isAdmin: z.boolean().default(false),
});
export type InviteUserRequest = z.input<typeof InviteUserRequest>;

/** The user is created even without mail; `inviteSent` false then (SPEC §6, ADR-20). */
export const InviteUserResponse = z.object({
  user: UserSchema,
  inviteSent: z.boolean(),
});
export type InviteUserResponse = z.infer<typeof InviteUserResponse>;

/** Clearing `isAdmin` or `active` is guarded by the last-admin rule (409 `people.last-admin`). */
export const UpdateUserRequest = z.strictObject({
  fullName: requiredText(L.personName).optional(),
  initials: z.string().trim().min(1).max(L.initials).optional(),
  roleTitle: optionalText(L.roleTitle),
  office: optionalText(L.office),
  defaultRateCents: Cents.optional(),
  isAdmin: z.boolean().optional(),
  active: z.boolean().optional(),
});
export type UpdateUserRequest = z.input<typeof UpdateUserRequest>;

/** External associate (no sign-in), for create and edit. */
export const SaveExternalRequest = z.strictObject({
  fullName: requiredText(L.personName),
  initials: z.string().trim().min(1).max(L.initials).optional(),
  roleTitle: optionalText(L.roleTitle),
  office: optionalText(L.office),
  email: Email.nullish(),
  active: z.boolean().optional(),
});
export type SaveExternalRequest = z.input<typeof SaveExternalRequest>;
