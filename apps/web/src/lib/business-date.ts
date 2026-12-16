"use client";
// The one reader of GET /business-date for the matter page and the new-matter screen: the Athens civil date of the business clock
// (SPEC ADR-27). The cache holds the RAW answer ({ businessDate }) under BUSINESS_DATE_QUERY_KEY. The request is not recorded
// in the audit log, so it is cheap to ask again; a page left open across midnight takes the new date on its next refetch
// (a new mount or a return to the window) once the cached one is older than a minute. The browser clock never decides a date.
import type { BusinessDateResponse } from "@nomodesk/shared";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { api } from "./api";

export const BUSINESS_DATE_QUERY_KEY = ["business-date"] as const;

/** How long the cached date counts as fresh, in milliseconds: at most a minute, so midnight reaches an open page quickly. */
export const BUSINESS_DATE_STALE_MS = 60_000;

export function useBusinessDateQuery(): UseQueryResult<BusinessDateResponse> {
  return useQuery({
    queryKey: BUSINESS_DATE_QUERY_KEY,
    queryFn: () => api.request("businessDate"),
    staleTime: BUSINESS_DATE_STALE_MS,
  });
}
