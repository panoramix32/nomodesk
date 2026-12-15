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
} as const;
export type ProblemCode = (typeof PROBLEM_CODES)[keyof typeof PROBLEM_CODES];
