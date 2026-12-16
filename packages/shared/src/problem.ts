// RFC 9457 problem details (SPEC §5): every error answer of the API.
import { z } from "zod";

export const PROBLEM_CONTENT_TYPE = "application/problem+json";

export const ProblemFieldError = z.object({
  /** Dotted path of the offending field, e.g. `name` or `links.0.url`. */
  path: z.string(),
  /** Stable code; the web maps it to Greek text. Never the offending value. */
  code: z.string(),
});
export type ProblemFieldError = z.infer<typeof ProblemFieldError>;

export const ProblemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  /** Stable machine code, for example `matter.archived`. */
  code: z.string(),
  requestId: z.string(),
  detail: z.string().optional(),
  errors: z.array(ProblemFieldError).optional(),
});
export type Problem = z.infer<typeof ProblemSchema>;

/**
 * Stable problem codes named by the spec and the acceptance criteria. The list is a reference for the API's error
 * factory and the web catalogue; `ProblemSchema.code` stays an open string so a new code is not a contract break.
 */
export const PROBLEM_CODES = {
  validation: "validation.failed",
  unauthenticated: "auth.unauthenticated",
  forbidden: "auth.forbidden",
  originRejected: "auth.origin-rejected",
  notFound: "not-found",
  rateLimited: "rate-limited",
  bodyTooLarge: "request.too-large",
  internal: "internal",
  matterArchived: "matter.archived",
  matterHasOpenSteps: "matter.has-open-steps",
  chainStale: "chain.stale",
  chainStepDelete: "action.in-chain",
  invoiceDuplicateNumber: "invoice.duplicate-number",
  paymentExceedsBalance: "payment.exceeds-balance",
  uploadTooLarge: "upload.too-large",
  uploadType: "upload.unsupported-type",
  storageQuotaExceeded: "storage.quota-exceeded",
  storageUnavailable: "storage.unavailable",
  eventTooManyFiles: "event.too-many-files",
  peopleLastAdmin: "people.last-admin",
  mailDisabled: "mail.disabled",
  categoryDuplicateName: "category.duplicate-name",
  clientConfirmName: "client.confirm-name-mismatch",
  /** Quick time on a step that is already done (SPEC §4.2). */
  actionDone: "action.done",
  /** Quick time that would take the step's quick entry of the day above 1 440 minutes (SPEC §4.2). */
  timeDayLimit: "time.day-limit",
  // The twelve codes that waves 1 and 2 answered from module-local constants (SPEC §5.4); values unchanged.
  /** `PUT …/steps` names a step id that is not a step of this chain (another chain, a standalone step, unknown). */
  chainStepUnknown: "chain.step-unknown",
  /** `PUT …/steps` names the same step id twice. */
  chainStepDuplicate: "chain.step-duplicate",
  /** `PUT …/steps` names a completed step: done steps are never sent, moved or edited by a chain edit. */
  chainStepDone: "chain.step-done",
  /** An owner that is not an active person of the practice (field error). */
  personUnknown: "person.unknown",
  /** The lead must be a user of the office, not an external associate (field error). */
  personNotUser: "person.not-user",
  /** A people list that leaves out the matter's lead (field error). */
  matterLeadRequired: "matter.lead-required",
  /** A matter opened or moved into an archived category (field error). */
  categoryArchived: "category.archived",
  /** A matter opened from an archived template (field error). */
  templateArchived: "template.archived",
  /** The template does not belong to the chosen category (field error). */
  templateCategoryMismatch: "template.category-mismatch",
  /** `completeActionId` names a step of another matter. */
  eventStepOtherMatter: "event.step-other-matter",
  /** Editing the date of an entry would collide with the quick entry of the same step, author and day. */
  eventQuickConflict: "event.quick-conflict",
  /** The entry moved to another matter between the upload's pre-check and its transaction. */
  uploadConflict: "upload.conflict",
  /** An invitation whose e-mail already belongs to a user of the practice or to any login (409 field error). */
  personDuplicateEmail: "person.duplicate-email",
  /** A template name already used in the same category (409 field error). */
  templateDuplicateName: "template.duplicate-name",
  // Wave 4 (SPEC §5.5).
  /** 400: an `Idempotency-Key` header that does not match `IdempotencyKey`, or one sent twice (SPEC §4.2). */
  idempotencyKeyInvalid: "idempotency.key-invalid",
  /** 409: the same key with a different request (another step or matter, another body) (SPEC §4.2). */
  idempotencyKeyReused: "idempotency.key-reused",
  /** 409: a removed person cannot be made active again or an admin (SPEC §6.1). */
  personRemoved: "person.removed",
  /** 502: the mail server did not take the invitation of a resend (SPEC §6, ADR-36). */
  mailFailed: "mail.failed",
} as const;
export type ProblemCode = (typeof PROBLEM_CODES)[keyof typeof PROBLEM_CODES];
