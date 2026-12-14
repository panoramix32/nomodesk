// The one error type every client call rejects with (SPEC §5 problem details).

export interface ApiFieldError {
  path: string;
  code: string;
}

export interface ApiErrorInit {
  status: number;
  code: string;
  requestId: string;
  errors?: ApiFieldError[];
  title?: string;
  detail?: string;
}

/** Status 0 is used when no HTTP answer arrived (network failure, CORS refusal, aborted request). */
export const NETWORK_ERROR_CODE = "network.unreachable";
export const INVALID_RESPONSE_CODE = "response.invalid";

export class ApiError extends Error {
  readonly status: number;
  /** Stable code (for example `matter.archived`); the web maps it to Greek text. */
  readonly code: string;
  /** Request id of the failed request, shown in error states; empty when the answer carried none. */
  readonly requestId: string;
  /** Field errors of a validation failure. */
  readonly errors?: ApiFieldError[];
  readonly title?: string;
  readonly detail?: string;

  constructor(init: ApiErrorInit) {
    super(init.title ? `${init.code}: ${init.title}` : init.code);
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.requestId = init.requestId;
    if (init.errors) this.errors = init.errors;
    if (init.title !== undefined) this.title = init.title;
    if (init.detail !== undefined) this.detail = init.detail;
  }

  static network(cause: unknown): ApiError {
    const error = new ApiError({ status: 0, code: NETWORK_ERROR_CODE, requestId: "" });
    (error as { cause?: unknown }).cause = cause;
    return error;
  }

  /** Builds the error from a non-2xx answer, reading problem+json when present. */
  static async fromResponse(response: Response): Promise<ApiError> {
    const headerRequestId = response.headers.get("x-request-id") ?? "";
    let body: unknown = null;
    if (/json/i.test(response.headers.get("content-type") ?? "")) {
      try {
        body = await response.json();
      } catch {
        body = null;
      }
    }
    return ApiError.fromBody(response.status, body, headerRequestId);
  }

  /** Builds the error from a status and a parsed body (problem+json or another JSON error shape). */
  static fromBody(status: number, body: unknown, fallbackRequestId = ""): ApiError {
    const problem = isRecord(body) ? body : {};
    const code = typeof problem.code === "string" && problem.code !== "" ? problem.code : defaultCode(status);
    const requestId = typeof problem.requestId === "string" ? problem.requestId : fallbackRequestId;
    const init: ApiErrorInit = { status, code, requestId };
    const errors = parseFieldErrors(problem.errors);
    if (errors) init.errors = errors;
    if (typeof problem.title === "string") init.title = problem.title;
    if (typeof problem.detail === "string") init.detail = problem.detail;
    return new ApiError(init);
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseFieldErrors(value: unknown): ApiFieldError[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .filter(isRecord)
    .map((entry) => ({ path: String(entry.path ?? ""), code: String(entry.code ?? "") }));
}

function defaultCode(status: number): string {
  if (status === 401) return "auth.unauthenticated";
  if (status === 403) return "auth.forbidden";
  if (status === 404) return "not-found";
  if (status === 413) return "request.too-large";
  if (status === 429) return "rate-limited";
  return `http.${status}`;
}
