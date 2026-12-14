import { isApiError } from "@nomodesk/api-client";

/** A client id that does not exist (404), or is not a valid id at all (400 on the path parameter). */
export function isClientNotFound(error: unknown): boolean {
  return isApiError(error) && (error.status === 404 || error.status === 400);
}
