"use client";
// The matter page reads: the page itself, its timeline (cursor pages), the business date (from GET /today, never from the
// browser clock) and, only when a step owner is not among the matter's people, the people directory.
import type { MatterPageResponse, Person, TimelineEvent, TimelineResponse } from "@nomodesk/shared";
import {
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
  type UseInfiniteQueryResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "@/lib/api";
import { useToday } from "@/features/today/queries";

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
  /** The request failed and there is no earlier answer to fall back on. */
  failed: boolean;
  retrying: boolean;
  retry: () => void;
}

/** The business date comes from GET /today (the matter page carries none). No fallback to the browser clock. */
export function useBusinessDate(): BusinessDate {
  const query = useToday("office");
  return {
    date: query.data?.date,
    failed: query.isError && !query.data,
    retrying: query.isFetching,
    retry: () => void query.refetch(),
  };
}

/**
 * Same key and same queryFn as the client card's name lookup (features/client/queries.ts): the cache holds the RAW answer
 * of GET /people ({ people: [...] }) and each reader selects what it needs. Both files pin the key and the shape in their
 * tests; change them together.
 */
export const PEOPLE_LIST_KEY = ["people", "list"] as const;

/** The people directory, fetched only when `needed` (a step owner is not listed on the matter). */
export function usePeopleDirectory(needed: boolean): UseQueryResult<Person[]> {
  return useQuery({
    queryKey: PEOPLE_LIST_KEY,
    queryFn: () => api.request("peopleList"),
    select: (response) => response.people,
    enabled: needed,
    staleTime: 60_000,
  });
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
