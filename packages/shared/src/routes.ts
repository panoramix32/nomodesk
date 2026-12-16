// The route table (SPEC §5): one entry per API route. The API registers its Fastify routes from these entries
// (`defineRoute`), OpenAPI is emitted from the same schemas, and `@nomodesk/api-client` is derived from this table
// (ADR-3). The six `/auth/…` paths are served by Better Auth and are deliberately NOT entries here (see `AUTH_PATHS`).
import type { z } from "zod";
import {
  ChainSchema,
  CreateActionRequest,
  QuickTimeRequest,
  QuickTimeResponse,
  ReplaceChainStepsRequest,
  StepSchema,
  TodayQuery,
  TodayResponse,
  UpdateActionRequest,
} from "./actions.js";
import {
  CreateCategoryRequest,
  InviteUserRequest,
  InviteUserResponse,
  SaveExternalRequest,
  SaveTemplateRequest,
  UpdateCategoryRequest,
  UpdateUserRequest,
  UserListResponse,
  UserSchema,
} from "./admin.js";
import { AttachmentSchema } from "./attachments.js";
import { AuditListResponse, AuditQuery } from "./audit.js";
import { MeResponse } from "./auth.js";
import {
  CalendarFeedCreated,
  CalendarFeedParams,
  CalendarFeedStatus,
  CalendarQuery,
  CalendarResponse,
  ICAL_CONTENT_TYPE,
} from "./calendar.js";
import {
  ClientCardResponse,
  ClientDuplicatesQuery,
  ClientDuplicatesResponse,
  ClientListResponse,
  ClientSchema,
  CreateClientRequest,
  UpdateClientRequest,
} from "./clients.js";
import {
  ActionIdParams,
  AttachmentIdParams,
  BinaryResponse,
  CategoryIdParams,
  ChainParams,
  ClientIdParams,
  EmptyResponse,
  EventIdParams,
  BusinessDateResponse,
  HealthResponse,
  InvoiceIdParams,
  MatterIdParams,
  PaymentIdParams,
  PersonIdParams,
  PublicConfigResponse,
  TemplateIdParams,
  TextResponse,
} from "./common.js";
import {
  CreateEventRequest,
  EventCreatedResponse,
  TimelineEventSchema,
  TimelineQuery,
  TimelineResponse,
  UpdateEventRequest,
} from "./events.js";
import {
  FinanceStatementResponse,
  InvoiceListQuery,
  InvoiceListResponse,
  InvoiceSchema,
  RecordInvoiceRequest,
  RecordPaymentRequest,
} from "./finance.js";
import {
  MatterOpenedResponse,
  MatterPageResponse,
  NextCodeResponse,
  OpenMatterRequest,
  RegisterQuery,
  RegisterResponse,
  SetAnchorDatesRequest,
  UpdateMatterRequest,
} from "./matters.js";
import { PeopleListResponse, PersonSchema, PracticeSummaryResponse } from "./people.js";
import { CLIENT_EXPORT_CONTENT_TYPE, DeleteClientRequest, MyDataExport } from "./privacy.js";
import { LookupQuery, LookupResponse } from "./search.js";
import { CategoryListResponse, TemplateListQuery, TemplateListResponse, TemplateSchema, CategorySchema } from "./taxonomy.js";

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];
export const AUTH_LEVELS = ["public", "user", "admin"] as const;
/** `public`: no session; `user`: a session; `admin`: a session with `isAdmin`. */
export type AuthLevel = (typeof AUTH_LEVELS)[number];
/** How the success body is carried: JSON, no body (204), file bytes, or text (the iCal feed). */
export type ResponseKind = "json" | "empty" | "binary" | "text";

export interface RouteDef {
  readonly method: HttpMethod;
  /** Fastify-style path; parameters are `:name` and match the keys of `params`. */
  readonly path: string;
  readonly auth: AuthLevel;
  readonly params?: z.ZodType;
  readonly query?: z.ZodType;
  /** JSON body schema. Absent on multipart routes. */
  readonly body?: z.ZodType;
  /** The request is `multipart/form-data` (field `file`), validated by the handler, not by a zod body schema. */
  readonly multipart?: boolean;
  /** Success body. `EmptyResponse` for 204, `BinaryResponse` / `TextResponse` for non-JSON answers. */
  readonly response: z.ZodType;
  /** Success status. */
  readonly status: 200 | 201 | 204;
  readonly responseKind: ResponseKind;
  /** Content type of a non-JSON success answer. */
  readonly contentType?: string;
  /**
   * The route accepts the `Idempotency-Key` header (SPEC §4.2, §5.5): `true` on one-click time and entry create,
   * absent on every other route. Data only: `defineRoute` and the OpenAPI output ignore it; the API client accepts
   * an `idempotencyKey` only for a route that has it.
   */
  readonly idempotent?: true;
}

function route<const R extends RouteDef>(def: R): R {
  return def;
}

const ok = { status: 200, responseKind: "json" } as const;
const created = { status: 201, responseKind: "json" } as const;
const noContent = { status: 204, responseKind: "empty", response: EmptyResponse } as const;

/** Every API route, in the order of the SPEC §5 table. */
export const routes = {
  // System
  health: route({ method: "GET", path: "/health", auth: "public", response: HealthResponse, ...ok }),
  config: route({ method: "GET", path: "/config", auth: "public", response: PublicConfigResponse, ...ok }),
  /** The Athens date of the business clock; not recorded in the audit log (SPEC §5.4, §7, ADR-27). */
  businessDate: route({ method: "GET", path: "/business-date", auth: "user", response: BusinessDateResponse, ...ok }),

  // Me
  me: route({ method: "GET", path: "/me", auth: "user", response: MeResponse, ...ok }),
  meReadySeen: route({ method: "POST", path: "/me/ready-seen", auth: "user", ...noContent }),
  meExport: route({ method: "GET", path: "/me/export", auth: "user", response: MyDataExport, ...ok }),
  calendarFeedStatus: route({ method: "GET", path: "/me/calendar-feed", auth: "user", response: CalendarFeedStatus, ...ok }),
  calendarFeedCreate: route({
    method: "POST",
    path: "/me/calendar-feed",
    auth: "user",
    response: CalendarFeedCreated,
    ...created,
  }),
  calendarFeedRevoke: route({ method: "DELETE", path: "/me/calendar-feed", auth: "user", ...noContent }),

  // Practice, people, taxonomy
  practiceSummary: route({
    method: "GET",
    path: "/practice/summary",
    auth: "user",
    response: PracticeSummaryResponse,
    ...ok,
  }),
  peopleList: route({ method: "GET", path: "/people", auth: "user", response: PeopleListResponse, ...ok }),
  categoriesList: route({ method: "GET", path: "/categories", auth: "user", response: CategoryListResponse, ...ok }),
  templatesList: route({
    method: "GET",
    path: "/templates",
    auth: "user",
    query: TemplateListQuery,
    response: TemplateListResponse,
    ...ok,
  }),

  // Register and clients
  register: route({ method: "GET", path: "/register", auth: "user", query: RegisterQuery, response: RegisterResponse, ...ok }),
  clientsList: route({ method: "GET", path: "/clients", auth: "user", response: ClientListResponse, ...ok }),
  clientDuplicates: route({
    method: "GET",
    path: "/clients/duplicates",
    auth: "user",
    query: ClientDuplicatesQuery,
    response: ClientDuplicatesResponse,
    ...ok,
  }),
  clientCard: route({
    method: "GET",
    path: "/clients/:clientId",
    auth: "user",
    params: ClientIdParams,
    response: ClientCardResponse,
    ...ok,
  }),
  clientCreate: route({
    method: "POST",
    path: "/clients",
    auth: "user",
    body: CreateClientRequest,
    response: ClientSchema,
    ...created,
  }),
  clientUpdate: route({
    method: "PATCH",
    path: "/clients/:clientId",
    auth: "user",
    params: ClientIdParams,
    body: UpdateClientRequest,
    response: ClientSchema,
    ...ok,
  }),
  clientExport: route({
    method: "GET",
    path: "/clients/:clientId/export",
    auth: "admin",
    params: ClientIdParams,
    response: BinaryResponse,
    status: 200,
    responseKind: "binary",
    contentType: CLIENT_EXPORT_CONTENT_TYPE,
  }),
  clientDelete: route({
    method: "DELETE",
    path: "/clients/:clientId",
    auth: "admin",
    params: ClientIdParams,
    body: DeleteClientRequest,
    ...noContent,
  }),

  // Matters
  matterNextCode: route({ method: "GET", path: "/matters/next-code", auth: "user", response: NextCodeResponse, ...ok }),
  matterOpen: route({
    method: "POST",
    path: "/matters",
    auth: "user",
    body: OpenMatterRequest,
    response: MatterOpenedResponse,
    ...created,
  }),
  matterPage: route({
    method: "GET",
    path: "/matters/:matterId",
    auth: "user",
    params: MatterIdParams,
    response: MatterPageResponse,
    ...ok,
  }),
  matterUpdate: route({
    method: "PATCH",
    path: "/matters/:matterId",
    auth: "user",
    params: MatterIdParams,
    body: UpdateMatterRequest,
    response: MatterPageResponse,
    ...ok,
  }),
  matterArchive: route({
    method: "POST",
    path: "/matters/:matterId/archive",
    auth: "user",
    params: MatterIdParams,
    response: MatterPageResponse,
    ...ok,
  }),
  matterReopen: route({
    method: "POST",
    path: "/matters/:matterId/reopen",
    auth: "user",
    params: MatterIdParams,
    response: MatterPageResponse,
    ...ok,
  }),
  matterAnchorDates: route({
    method: "PUT",
    path: "/matters/:matterId/anchor-dates",
    auth: "user",
    params: MatterIdParams,
    body: SetAnchorDatesRequest,
    response: MatterPageResponse,
    ...ok,
  }),
  chainReplaceSteps: route({
    method: "PUT",
    path: "/matters/:matterId/chains/:chainId/steps",
    auth: "user",
    params: ChainParams,
    body: ReplaceChainStepsRequest,
    response: ChainSchema,
    ...ok,
  }),

  // Timeline and attachments
  timeline: route({
    method: "GET",
    path: "/matters/:matterId/events",
    auth: "user",
    params: MatterIdParams,
    query: TimelineQuery,
    response: TimelineResponse,
    ...ok,
  }),
  eventCreate: route({
    method: "POST",
    path: "/matters/:matterId/events",
    auth: "user",
    params: MatterIdParams,
    body: CreateEventRequest,
    response: EventCreatedResponse,
    idempotent: true,
    ...created,
  }),
  eventUpdate: route({
    method: "PATCH",
    path: "/events/:eventId",
    auth: "user",
    params: EventIdParams,
    body: UpdateEventRequest,
    response: TimelineEventSchema,
    ...ok,
  }),
  eventDelete: route({ method: "DELETE", path: "/events/:eventId", auth: "user", params: EventIdParams, ...noContent }),
  attachmentUpload: route({
    method: "POST",
    path: "/events/:eventId/attachments",
    auth: "user",
    params: EventIdParams,
    multipart: true,
    response: AttachmentSchema,
    ...created,
  }),
  attachmentDownload: route({
    method: "GET",
    path: "/attachments/:attachmentId/download",
    auth: "user",
    params: AttachmentIdParams,
    response: BinaryResponse,
    status: 200,
    responseKind: "binary",
  }),
  attachmentDelete: route({
    method: "DELETE",
    path: "/attachments/:attachmentId",
    auth: "user",
    params: AttachmentIdParams,
    ...noContent,
  }),

  // Σήμερα and steps
  today: route({ method: "GET", path: "/today", auth: "user", query: TodayQuery, response: TodayResponse, ...ok }),
  actionCreate: route({
    method: "POST",
    path: "/matters/:matterId/actions",
    auth: "user",
    params: MatterIdParams,
    body: CreateActionRequest,
    response: StepSchema,
    ...created,
  }),
  actionUpdate: route({
    method: "PATCH",
    path: "/actions/:actionId",
    auth: "user",
    params: ActionIdParams,
    body: UpdateActionRequest,
    response: StepSchema,
    ...ok,
  }),
  actionDelete: route({ method: "DELETE", path: "/actions/:actionId", auth: "user", params: ActionIdParams, ...noContent }),
  actionComplete: route({
    method: "POST",
    path: "/actions/:actionId/complete",
    auth: "user",
    params: ActionIdParams,
    response: StepSchema,
    ...ok,
  }),
  actionReopen: route({
    method: "POST",
    path: "/actions/:actionId/reopen",
    auth: "user",
    params: ActionIdParams,
    response: StepSchema,
    ...ok,
  }),
  actionQuickTime: route({
    method: "POST",
    path: "/actions/:actionId/quick-time",
    auth: "user",
    params: ActionIdParams,
    body: QuickTimeRequest,
    response: QuickTimeResponse,
    idempotent: true,
    ...ok,
  }),

  // Lookup and calendar
  lookup: route({ method: "GET", path: "/lookup", auth: "user", query: LookupQuery, response: LookupResponse, ...ok }),
  calendar: route({ method: "GET", path: "/calendar", auth: "user", query: CalendarQuery, response: CalendarResponse, ...ok }),
  calendarFeedIcs: route({
    method: "GET",
    path: "/ical/:token/nomodesk.ics",
    auth: "public",
    params: CalendarFeedParams,
    response: TextResponse,
    status: 200,
    responseKind: "text",
    contentType: ICAL_CONTENT_TYPE,
  }),

  // Finance
  financeStatement: route({
    method: "GET",
    path: "/finance/statement",
    auth: "user",
    response: FinanceStatementResponse,
    ...ok,
  }),
  invoicesList: route({
    method: "GET",
    path: "/invoices",
    auth: "user",
    query: InvoiceListQuery,
    response: InvoiceListResponse,
    ...ok,
  }),
  invoiceRecord: route({
    method: "POST",
    path: "/invoices",
    auth: "user",
    body: RecordInvoiceRequest,
    response: InvoiceSchema,
    ...created,
  }),
  invoiceDelete: route({
    method: "DELETE",
    path: "/invoices/:invoiceId",
    auth: "admin",
    params: InvoiceIdParams,
    ...noContent,
  }),
  paymentRecord: route({
    method: "POST",
    path: "/invoices/:invoiceId/payments",
    auth: "user",
    params: InvoiceIdParams,
    body: RecordPaymentRequest,
    response: InvoiceSchema,
    ...ok,
  }),
  paymentDelete: route({
    method: "DELETE",
    path: "/payments/:paymentId",
    auth: "admin",
    params: PaymentIdParams,
    ...noContent,
  }),

  // Administration
  categoryCreate: route({
    method: "POST",
    path: "/categories",
    auth: "admin",
    body: CreateCategoryRequest,
    response: CategorySchema,
    ...created,
  }),
  categoryUpdate: route({
    method: "PATCH",
    path: "/categories/:categoryId",
    auth: "admin",
    params: CategoryIdParams,
    body: UpdateCategoryRequest,
    response: CategorySchema,
    ...ok,
  }),
  templateCreate: route({
    method: "POST",
    path: "/templates",
    auth: "admin",
    body: SaveTemplateRequest,
    response: TemplateSchema,
    ...created,
  }),
  templateSave: route({
    method: "PUT",
    path: "/templates/:templateId",
    auth: "admin",
    params: TemplateIdParams,
    body: SaveTemplateRequest,
    response: TemplateSchema,
    ...ok,
  }),
  templateReview: route({
    method: "POST",
    path: "/templates/:templateId/review",
    auth: "admin",
    params: TemplateIdParams,
    response: TemplateSchema,
    ...ok,
  }),
  templateArchive: route({
    method: "DELETE",
    path: "/templates/:templateId",
    auth: "admin",
    params: TemplateIdParams,
    ...noContent,
  }),
  usersList: route({ method: "GET", path: "/users", auth: "admin", response: UserListResponse, ...ok }),
  userInvite: route({
    method: "POST",
    path: "/users",
    auth: "admin",
    body: InviteUserRequest,
    response: InviteUserResponse,
    ...created,
  }),
  userUpdate: route({
    method: "PATCH",
    path: "/users/:personId",
    auth: "admin",
    params: PersonIdParams,
    body: UpdateUserRequest,
    response: UserSchema,
    ...ok,
  }),
  userResendInvite: route({
    method: "POST",
    path: "/users/:personId/resend-invite",
    auth: "admin",
    params: PersonIdParams,
    ...noContent,
  }),
  userRemove: route({ method: "DELETE", path: "/users/:personId", auth: "admin", params: PersonIdParams, ...noContent }),
  externalCreate: route({
    method: "POST",
    path: "/externals",
    auth: "admin",
    body: SaveExternalRequest,
    response: PersonSchema,
    ...created,
  }),
  externalUpdate: route({
    method: "PATCH",
    path: "/externals/:personId",
    auth: "admin",
    params: PersonIdParams,
    body: SaveExternalRequest,
    response: PersonSchema,
    ...ok,
  }),
  auditList: route({ method: "GET", path: "/audit", auth: "admin", query: AuditQuery, response: AuditListResponse, ...ok }),
} as const;

export type Routes = typeof routes;
export type RouteKey = keyof Routes;
export const routeKeys = Object.keys(routes) as RouteKey[];

// ---------------------------------------------------------------------------------------------------------------------
// Types derived from the table (used by the API client and by the API's `defineRoute`)
// ---------------------------------------------------------------------------------------------------------------------
type Simplify<T> = { [K in keyof T]: T[K] } & {};
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
type Nothing = {};

type ParamsPart<R> = R extends { params: infer S extends z.ZodType } ? { params: z.input<S> } : Nothing;
type QueryPart<R> = R extends { query: infer S extends z.ZodType }
  ? Nothing extends z.input<S>
    ? { query?: z.input<S> }
    : { query: z.input<S> }
  : Nothing;
type BodyPart<R> = R extends { multipart: true }
  ? { body: FormData }
  : R extends { body: infer S extends z.ZodType }
    ? { body: z.input<S> }
    : Nothing;

type NoInput = { [key: string]: never };
type InputOf<R> = Simplify<ParamsPart<R> & QueryPart<R> & BodyPart<R>>;

/**
 * What a caller sends for a route: `params`, `query` and `body`, each only when the route defines it. A route
 * without any of them takes an empty object (any key is a type error).
 */
export type RouteInput<K extends RouteKey> = keyof InputOf<Routes[K]> extends never ? NoInput : InputOf<Routes[K]>;

/** What a caller receives: the parsed JSON, `null` for 204, a `Blob` for files, a string for text. */
export type RouteOutput<K extends RouteKey> = Routes[K] extends { responseKind: "binary" }
  ? Blob
  : Routes[K] extends { responseKind: "empty" }
    ? null
    : z.output<Routes[K]["response"]>;

/** Parsed (server-side) request parts of a route. */
export type RouteParams<K extends RouteKey> = Routes[K] extends { params: infer S extends z.ZodType } ? z.output<S> : undefined;
export type RouteQuery<K extends RouteKey> = Routes[K] extends { query: infer S extends z.ZodType } ? z.output<S> : undefined;
export type RouteBody<K extends RouteKey> = Routes[K] extends { body: infer S extends z.ZodType } ? z.output<S> : undefined;

// ---------------------------------------------------------------------------------------------------------------------
// Runtime helpers
// ---------------------------------------------------------------------------------------------------------------------
const PATH_PARAM = /:([A-Za-z][A-Za-z0-9_]*)/g;

/** Names of the `:params` in a path, in order. */
export function pathParamNames(path: string): string[] {
  return Array.from(path.matchAll(PATH_PARAM), (m) => m[1] as string);
}

/** Fills the `:params` of a path, percent-encoding each value. Throws when one is missing. */
export function buildPath(path: string, params: Readonly<Record<string, unknown>> = {}): string {
  return path.replace(PATH_PARAM, (_match, name: string) => {
    const value = params[name];
    if (value === undefined || value === null || value === "") {
      throw new TypeError(`Missing path parameter "${name}" for ${path}`);
    }
    return encodeURIComponent(String(value));
  });
}
