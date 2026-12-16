// Typed fetch client derived from the route table of @nomodesk/shared (ADR-3): one `request(key, input)` for every
// route, with params, query and body typed from the route's zod schemas. No code generation.
import {
  ATTACHMENT_FIELD,
  buildPath,
  IDEMPOTENCY_HEADER,
  routes,
  type Attachment,
  type RouteDef,
  type RouteInput,
  type RouteKey,
  type RouteOutput,
  type Routes,
} from "@nomodesk/shared";
import { createAuthApi, type AuthApi } from "./auth.js";
import { ApiError, INVALID_RESPONSE_CODE } from "./errors.js";

export interface ApiClientOptions {
  /** API origin, e.g. `https://api.example.org` (a trailing slash is ignored). */
  baseUrl: string;
  /** Defaults to the global `fetch`, looked up at call time. */
  fetch?: typeof fetch;
}

/**
 * What `request` takes for a route: its params, query and body and, only on a route marked `idempotent: true`
 * (SPEC §4.2, §5.5), an optional `idempotencyKey` made by the caller with `newIdempotencyKey`. The client never makes
 * a key itself.
 */
export type RequestInput<K extends RouteKey> = Routes[K] extends { idempotent: true }
  ? RouteInput<K> & { idempotencyKey?: string | undefined }
  : RouteInput<K>;

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
type InputArgs<K extends RouteKey> = {} extends RequestInput<K> ? [input?: RequestInput<K>] : [input: RequestInput<K>];

export interface ApiClient extends AuthApi {
  readonly baseUrl: string;
  /** Calls a route. Resolves with the parsed body (`null` for 204, `Blob` for files); rejects with `ApiError`. */
  request<K extends RouteKey>(key: K, ...args: InputArgs<K>): Promise<RouteOutput<K>>;
  /** Absolute URL of a route (for links and downloads). */
  url<K extends RouteKey>(key: K, input?: { params?: Record<string, unknown>; query?: Record<string, unknown> }): string;
  /** `POST /events/:eventId/attachments` with the multipart field `file`. */
  uploadAttachment(eventId: string, file: File): Promise<Attachment>;
  /** URL of `GET /attachments/:attachmentId/download` (opened by the browser with the session cookie). */
  attachmentDownloadUrl(id: string): string;
  /** URL of `GET /clients/:clientId/export` (admin; a ZIP). */
  clientExportUrl(id: string): string;
}

interface RequestParts {
  params?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: unknown;
  /** Sent as the `Idempotency-Key` header when it is a string; absent or undefined, no such header is sent. */
  idempotencyKey?: string | undefined;
}

function appendQuery(url: string, query: Record<string, unknown> | undefined): string {
  if (!query) return url;
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined && item !== null) search.append(name, String(item));
    }
  }
  const text = search.toString();
  return text ? `${url}?${text}` : url;
}

async function readSuccess(def: RouteDef, response: Response): Promise<unknown> {
  if (def.responseKind === "empty" || response.status === 204) return null;
  if (def.responseKind === "binary") return response.blob();
  if (def.responseKind === "text") return response.text();
  try {
    return await response.json();
  } catch {
    throw new ApiError({
      status: response.status,
      code: INVALID_RESPONSE_CODE,
      requestId: response.headers.get("x-request-id") ?? "",
    });
  }
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const doFetch: typeof fetch = (input, init) => (options.fetch ?? globalThis.fetch)(input, init);

  function urlFor(def: RouteDef, parts: RequestParts): string {
    return appendQuery(baseUrl + buildPath(def.path, parts.params ?? {}), parts.query);
  }

  async function send(def: RouteDef, parts: RequestParts): Promise<unknown> {
    const headers: Record<string, string> = {
      accept: def.responseKind === "json" ? "application/json, application/problem+json" : "*/*",
    };
    if (def.idempotent === true && typeof parts.idempotencyKey === "string") {
      headers[IDEMPOTENCY_HEADER] = parts.idempotencyKey;
    }
    let body: BodyInit | undefined;
    if (def.multipart) {
      body = parts.body as FormData;
    } else if (parts.body !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(parts.body);
    }
    const url = urlFor(def, parts);
    const init: RequestInit = { method: def.method, headers, credentials: "include" };
    if (body !== undefined) init.body = body;

    let response: Response;
    try {
      response = await doFetch(url, init);
    } catch (cause) {
      throw ApiError.network(cause);
    }
    if (!response.ok) throw await ApiError.fromResponse(response);
    return readSuccess(def, response);
  }

  const client: ApiClient = {
    ...createAuthApi({ baseUrl, ...(options.fetch ? { fetch: options.fetch } : {}) }),
    baseUrl,
    request(key, ...args) {
      const def: RouteDef = routes[key];
      return send(def, (args[0] ?? {}) as RequestParts) as Promise<RouteOutput<typeof key>>;
    },
    url(key, input = {}) {
      return urlFor(routes[key], input);
    },
    async uploadAttachment(eventId, file) {
      const form = new FormData();
      form.append(ATTACHMENT_FIELD, file, file.name);
      return client.request("attachmentUpload", { params: { eventId }, body: form });
    },
    attachmentDownloadUrl(id) {
      return urlFor(routes.attachmentDownload, { params: { attachmentId: id } });
    },
    clientExportUrl(id) {
      return urlFor(routes.clientExport, { params: { clientId: id } });
    },
  };
  return client;
}
