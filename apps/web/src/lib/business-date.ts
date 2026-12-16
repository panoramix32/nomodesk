"use client";
// The one reader of GET /business-date for the matter page and the new-matter screen: the Athens civil date of the business
// clock (SPEC ADR-27). The cache holds the RAW answer ({ businessDate }) under BUSINESS_DATE_QUERY_KEY. The request is not
// recorded in the audit log, so it is cheap to ask again. The client turns window-focus refetching off globally; this query
// turns it back on, and adds a refetch once a minute while the tab is visible, so a page left open across midnight shows the
// new date on the next return to the window or within a minute when it is in view (never decided by the browser clock).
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
    // The global default is off; a date that is a day old is wrong on every step, so this read refreshes when the window
    // is back (a stale answer only) and on a light timer that React Query pauses while the tab is hidden.
    refetchOnWindowFocus: true,
    refetchInterval: BUSINESS_DATE_STALE_MS,
    refetchIntervalInBackground: false,
  });
}
