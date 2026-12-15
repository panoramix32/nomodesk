"use client";
// The reads of the calendar screen. Everything it caches sits under the root `["calendar", …]` and the cache holds the raw answer of
// each route. One request per visible range: moving the selection inside a loaded month asks for nothing.
//
// The business date has its own read of the unaudited `GET /business-date`: `useBusinessDate` and `GET /today` each write an
// audit row per call, which a calendar view must not do, and the browser clock is never consulted.
import type { BusinessDateResponse, CalendarResponse } from "@nomodesk/shared";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const CALENDAR_ROOT = ["calendar"] as const;
export const CALENDAR_BUSINESS_DATE_KEY = ["calendar", "business-date"] as const;
export const calendarRangeKey = (from: string, to: string) => ["calendar", "range", from, to] as const;

export function useCalendarBusinessDate(): UseQueryResult<BusinessDateResponse> {
  return useQuery({ queryKey: CALENDAR_BUSINESS_DATE_KEY, queryFn: () => api.request("businessDate"), staleTime: 5 * 60_000 });
}

/** `GET /calendar` for one visible range; `null` until the range is known (the week view waits for the business date). */
export function useCalendarRange(range: { from: string; to: string } | null): UseQueryResult<CalendarResponse> {
  return useQuery({
    queryKey: range ? calendarRangeKey(range.from, range.to) : [...CALENDAR_ROOT, "range", null],
    queryFn: () => api.request("calendar", { query: { from: range!.from, to: range!.to } }),
    enabled: range !== null,
  });
}
