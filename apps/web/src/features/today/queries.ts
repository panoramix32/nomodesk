"use client";
// The Σήμερα read: GET /today for a scope. The business date comes in the answer (`date`, Athens civil date).
import type { TodayResponse } from "@nomodesk/shared";
import { keepPreviousData, useQuery, type QueryClient, type UseQueryResult } from "@tanstack/react-query";
import { api } from "@/lib/api";

export type TodayScope = "office" | "me";

export const TODAY_QUERY_ROOT = ["today"] as const;
export const todayQueryKey = (scope: TodayScope) => [...TODAY_QUERY_ROOT, scope] as const;

export function useToday(scope: TodayScope): UseQueryResult<TodayResponse> {
  return useQuery({
    queryKey: todayQueryKey(scope),
    queryFn: () => api.request("today", { query: { scope } }),
    // Switching scope keeps the rows on screen until the other answer arrives; no skeleton flash, no lost focus.
    placeholderData: keepPreviousData,
  });
}

/** The title of a step as the cached Σήμερα answers know it (the quick-time answer carries only the matter code). */
export function findCachedStepTitle(queryClient: QueryClient, actionId: string): string | undefined {
  for (const [, data] of queryClient.getQueriesData<TodayResponse>({ queryKey: TODAY_QUERY_ROOT })) {
    const found = [...(data?.overdue ?? []), ...(data?.today ?? []), ...(data?.upcoming ?? [])].find((a) => a.id === actionId);
    if (found) return found.title;
  }
  return undefined;
}
