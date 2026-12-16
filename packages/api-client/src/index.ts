// @nomodesk/api-client — typed fetch client for the Nomodesk API, derived from the route table in @nomodesk/shared.
export { createApiClient, type ApiClient, type ApiClientOptions, type RequestInput } from "./client.js";
export {
  ApiError,
  INVALID_RESPONSE_CODE,
  NETWORK_ERROR_CODE,
  isApiError,
  type ApiErrorInit,
  type ApiFieldError,
} from "./errors.js";
export { authErrorCode, createAuthApi, type AuthApi, type AuthApiOptions, type AuthSession } from "./auth.js";
export type { RouteInput, RouteKey, RouteOutput } from "@nomodesk/shared";
