"use client";
// The three /me/calendar-feed routes. The status lives under its own key, one entry per person
// (`["calendar-feed", personId]`), with one cached shape (the raw answer, which never carries the URL): a status read for
// one person can never render for another, and the panel removes the entries when it closes or unmounts. The writes are
// plain calls, not react-query mutations: the create answer carries the URL, and a mutation would keep it in the mutation
// cache; the panel takes it straight into its own state instead.
import type { CalendarFeedStatus } from "@nomodesk/shared";
import { useQuery, type QueryClient, type UseQueryResult } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const CALENDAR_FEED_KEY = ["calendar-feed"] as const;

/** The status key of one person. */
export function feedStatusKey(personId: string): readonly [string, string] {
  return [CALENDAR_FEED_KEY[0], personId];
}

/** `GET /me/calendar-feed` for the signed-in person, read only while the panel is open and the person is known. */
export function useFeedStatus(personId: string | undefined, enabled: boolean): UseQueryResult<CalendarFeedStatus> {
  return useQuery({
    // Closed, or with nobody signed in, the panel observes an empty placeholder key, never the status of a person.
    queryKey: enabled && personId ? feedStatusKey(personId) : [CALENDAR_FEED_KEY[0], null],
    queryFn: () => api.request("calendarFeedStatus"),
    enabled: enabled && personId !== undefined,
  });
}

/** `POST /me/calendar-feed`: creates the feed or replaces it. The answer is the only place the URL ever appears. */
export function createFeed(): Promise<unknown> {
  return api.request("calendarFeedCreate");
}

/** `DELETE /me/calendar-feed`. */
export async function revokeFeed(): Promise<void> {
  await api.request("calendarFeedRevoke");
}

/** Stores what is known after a successful write: the status only, never the URL. */
export function storeFeedStatus(
  queryClient: QueryClient,
  personId: string | undefined,
  status: CalendarFeedStatus,
): void {
  if (personId) queryClient.setQueryData<CalendarFeedStatus>(feedStatusKey(personId), status);
}

/** After a failed write the outcome may be unknown: read the status again. */
export function refreshFeedStatus(queryClient: QueryClient, personId: string | undefined): void {
  if (personId) void queryClient.invalidateQueries({ queryKey: feedStatusKey(personId), exact: true });
}

/** Drops every cached status (all persons), so nothing read now is shown later. */
export function forgetFeedStatus(queryClient: QueryClient): void {
  queryClient.removeQueries({ queryKey: CALENDAR_FEED_KEY });
}

/** Drops the cached status of every person but `personId`. */
export function forgetOtherStatuses(queryClient: QueryClient, personId: string | undefined): void {
  queryClient.removeQueries({ queryKey: CALENDAR_FEED_KEY, predicate: (query) => query.queryKey[1] !== personId });
}
