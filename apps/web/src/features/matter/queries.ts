"use client";
// The matter page reads: the page itself, its timeline (cursor pages), the business date (from GET /business-date, never
// from the browser clock) and, only when a step owner is not among the matter's people, the people directory (lib/people.ts).
import type { MatterPageResponse, Person, TimelineEvent, TimelineResponse } from "@nomodesk/shared";
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type UseInfiniteQueryResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { BUSINESS_DATE_QUERY_KEY, useBusinessDateQuery } from "@/lib/business-date";
import { usePeopleList } from "@/lib/people";

export const matterQueryKey = (matterId: string) => ["matter", matterId] as const;
export const timelineQueryKey = (matterId: string) => ["timeline", matterId] as const;

export function useMatterPage(matterId: string): UseQueryResult<MatterPageResponse> {
  return useQuery({
    queryKey: matterQueryKey(matterId),
    queryFn: () => api.request("matterPage", { params: { matterId } }),
  });
}

export type TimelinePages = InfiniteData<TimelineResponse, string | undefined>;

export function useTimeline(matterId: string): UseInfiniteQueryResult<TimelinePages> {
  return useInfiniteQuery({
    queryKey: timelineQueryKey(matterId),
    queryFn: ({ pageParam }) =>
      api.request("timeline", { params: { matterId }, query: pageParam ? { cursor: pageParam } : {} }),
    initialPageParam: undefined as string | undefined,
    // The cursor goes back to the API exactly as it came.
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** The loaded entries in the order the API gave them (a refetch can repeat an entry across two pages: first one wins). */
export function flattenTimeline(data: TimelinePages | undefined): TimelineEvent[] {
  const seen = new Set<string>();
  const events: TimelineEvent[] = [];
  for (const page of data?.pages ?? []) {
    for (const event of page.events) {
      if (seen.has(event.id)) continue;
      seen.add(event.id);
      events.push(event);
    }
  }
  return events;
}

export interface BusinessDate {
  /** The civil date the API answered with; undefined while it is unknown. */
  date: string | undefined;
  /**
   * There is no date to use: the request failed, or it has been pending for BUSINESS_DATE_WAIT_MS. The page then writes
   * plain dates and shows the notice. False again as soon as the date arrives.
   */
  failed: boolean;
  retrying: boolean;
  retry: () => void;
}

/** How long the matter page waits for the business date before it paints plain dates (ADR-25). */
export const BUSINESS_DATE_WAIT_MS = 3000;

/**
 * The business date comes from GET /business-date (lib/business-date.ts; the matter page carries none). No fallback to the browser clock. The wait is
 * bounded: after BUSINESS_DATE_WAIT_MS without an answer the date counts as failed; a retry starts a new bound, and a
 * date that arrives later replaces the plain dates and removes the notice.
 */
export function useBusinessDate(): BusinessDate {
  const query = useBusinessDateQuery();
  const queryClient = useQueryClient();
  const hasDate = query.data !== undefined;
  // The attempt (first load = 0, each retry +1) and the attempt whose bound ran out; derived, so nothing is reset by hand.
  const [attempt, setAttempt] = useState(0);
  const [expiredAttempt, setExpiredAttempt] = useState<number | null>(null);
  useEffect(() => {
    if (hasDate) return undefined;
    const timer = setTimeout(() => setExpiredAttempt(attempt), BUSINESS_DATE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [hasDate, attempt]);
  const expired = !hasDate && expiredAttempt === attempt;
  return {
    date: query.data?.businessDate,
    failed: !hasDate && (query.isError || expired),
    // A retry in flight disables the button; once its own bound has run out it can be pressed again.
    retrying: attempt > 0 && query.isFetching && !expired,
    retry: () => {
      setAttempt((current) => current + 1);
      // A request that never answers is still "in flight" for React Query, and a refetch would return that same promise:
      // cancel it first so the retry sends a new request.
      void queryClient.cancelQueries({ queryKey: BUSINESS_DATE_QUERY_KEY }).then(() => query.refetch());
    },
  };
}

/** The people directory, fetched only when `needed` (a step owner is not listed on the matter). */
export function usePeopleDirectory(needed: boolean): UseQueryResult<Person[]> {
  return usePeopleList({ enabled: needed });
}

/** Owner names and initials by person id: the matter's own people first, the directory for anyone else. */
export function useOwnerLookup(page: MatterPageResponse) {
  const listed = useMemo(() => new Map(page.people.map((p) => [p.id, p] as const)), [page.people]);
  const steps = [...page.chains.flatMap((chain) => chain.steps), ...page.standaloneSteps];
  const missing = steps.some((step) => !listed.has(step.ownerPersonId));
  const directory = usePeopleDirectory(missing);
  // Data that is not a list (a stale or foreign cache entry) is ignored for the lookup; a failed request still shows as
  // `unavailable` below, and a select that throws surfaces as that same error state.
  const directoryList = Array.isArray(directory.data) ? directory.data : undefined;
  const extra = useMemo(() => new Map((directoryList ?? []).map((p) => [p.id, p] as const)), [directoryList]);
  return {
    /** Undefined while the directory is loading or after it failed. */
    find: (personId: string): { fullName: string; initials: string; kind: "user" | "external" } | undefined =>
      listed.get(personId) ?? extra.get(personId),
    /** True when some owner could not be resolved because the directory request failed. */
    unavailable: missing && directory.isError,
  };
}
