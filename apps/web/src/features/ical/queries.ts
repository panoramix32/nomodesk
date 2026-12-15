"use client";
// The three /me/calendar-feed routes. The status has its own key and one cached shape (the raw answer, which never
// carries the URL). The writes are plain calls, not react-query mutations: the create answer carries the URL, and a
// mutation would keep it in the mutation cache; the panel takes it straight into its own state instead.
import type { CalendarFeedCreated, CalendarFeedStatus } from "@nomodesk/shared";
import { useQuery, type QueryClient, type UseQueryResult } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const CALENDAR_FEED_KEY = ["calendar-feed"] as const;

/** `GET /me/calendar-feed`, read only while the panel is open. */
export function useFeedStatus(enabled: boolean): UseQueryResult<CalendarFeedStatus> {
  return useQuery({
    queryKey: CALENDAR_FEED_KEY,
    queryFn: () => api.request("calendarFeedStatus"),
    enabled,
  });
}

/** `POST /me/calendar-feed`: creates the feed or replaces it. The answer is the only place the URL ever appears. */
export function createFeed(): Promise<CalendarFeedCreated> {
  return api.request("calendarFeedCreate");
}

/** `DELETE /me/calendar-feed`. */
export async function revokeFeed(): Promise<void> {
  await api.request("calendarFeedRevoke");
}

/** Stores what is known after a successful write: the status only, never the URL. */
export function storeFeedStatus(queryClient: QueryClient, status: CalendarFeedStatus): void {
  queryClient.setQueryData<CalendarFeedStatus>(CALENDAR_FEED_KEY, status);
}

/** After a failed write the outcome may be unknown: read the status again. */
export function refreshFeedStatus(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: CALENDAR_FEED_KEY, exact: true });
}
