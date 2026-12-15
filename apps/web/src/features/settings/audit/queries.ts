"use client";
// The access log (GET /audit, admins only). Every request is itself recorded by the API, so this reads only what the
// person asks for: one request per search (applying the filters, refreshing, opening the page), the next page only on
// request, never on focus, never polled, never retried by itself. A cached answer is never shown as current: each search
// has its own key (`search`, a counter the screen raises), and an answer nobody shows is dropped at once (`gcTime` 0), so
// clearing the filters or coming back to the page asks the API again instead of showing an older list.
import type { AuditListResponse, AuditQuery } from "@nomodesk/shared";
import { useInfiniteQuery, type InfiniteData, type UseInfiniteQueryResult } from "@tanstack/react-query";
import { api } from "@/lib/api";

export type AuditFilters = Omit<AuditQuery, "cursor">;

export const AUDIT_QUERY_ROOT = ["settings", "audit"] as const;

/** Only the filters that are set, in a fixed order. */
export function filterQuery(filters: AuditFilters): AuditFilters {
  const query: AuditFilters = {};
  if (filters.clientId) query.clientId = filters.clientId;
  if (filters.actorId) query.actorId = filters.actorId;
  if (filters.from) query.from = filters.from;
  if (filters.to) query.to = filters.to;
  return query;
}

export function sameFilters(a: AuditFilters, b: AuditFilters): boolean {
  return JSON.stringify(filterQuery(a)) === JSON.stringify(filterQuery(b));
}

export function useAuditLog(
  filters: AuditFilters,
  search: number,
): UseInfiniteQueryResult<InfiniteData<AuditListResponse, string | undefined>> {
  const query = filterQuery(filters);
  return useInfiniteQuery({
    queryKey: [...AUDIT_QUERY_ROOT, query, search],
    queryFn: ({ pageParam }) =>
      api.request("auditList", { query: pageParam ? { ...query, cursor: pageParam } : query }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
}
