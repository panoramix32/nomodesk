"use client";
// The one reader of GET /lookup. Every call writes an audit row (SPEC section 7), so the palette asks for as little as it can:
// one request per distinct query string, none while it is closed, and a request whose answer is no longer wanted is aborted.
// The api-client has no abort option, so the request is made here from the client's own URL and error type.
import { ApiError, INVALID_RESPONSE_CODE } from "@nomodesk/api-client";
import { LookupResponse } from "@nomodesk/shared";
import { api } from "@/lib/api";

/** Root of every lookup key; one key per query string, one cached shape (`LookupResponse`). */
export const LOOKUP_QUERY_ROOT = ["lookup"] as const;
export const lookupQueryKey = (q: string) => [...LOOKUP_QUERY_ROOT, q] as const;

/** Milliseconds after the last key before a search is sent. */
export const LOOKUP_DEBOUNCE_MS = 250;

export async function fetchLookup(q: string, signal: AbortSignal): Promise<LookupResponse> {
  const url = api.url("lookup", q === "" ? {} : { query: { q } });
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: "include",
      headers: { accept: "application/json, application/problem+json" },
      signal,
    });
  } catch (cause) {
    // An aborted request is not a failure of the lookup: the caller dropped it.
    if (signal.aborted) throw cause;
    throw ApiError.network(cause);
  }
  if (!response.ok) throw await ApiError.fromResponse(response);
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const parsed = LookupResponse.safeParse(body);
  if (!parsed.success) {
    throw new ApiError({
      status: response.status,
      code: INVALID_RESPONSE_CODE,
      requestId: response.headers.get("x-request-id") ?? "",
    });
  }
  return parsed.data;
}

