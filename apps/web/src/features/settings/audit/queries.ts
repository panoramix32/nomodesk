"use client";
// The access log (GET /audit, admins only). Every request is itself recorded by the API, so this reads only what the
// person asks for: one request per applied filter (cached per filter, never refetched on focus, never polled, not retried
// by itself), and the next page only on request. A filter change is a new key, so the cursor starts again.
import type { AuditListResponse, AuditQuery } from "@nomodesk/shared";
import { useInfiniteQuery, type InfiniteData, type UseInfiniteQueryResult } from "@tanstack/react-query";
import { api } from "@/lib/api";

export type AuditFilters = Omit<AuditQuery, "cursor">;

export const AUDIT_QUERY_ROOT = ["settings", "audit"] as const;

/** Only the filters that are set, in a fixed order, so equal filters share one cache entry. */
export function filterQuery(filters: AuditFilters): AuditFilters {
  const query: AuditFilters = {};
  if (filters.clientId) query.clientId = filters.clientId;
  if (filters.actorId) query.actorId = filters.actorId;
  if (filters.from) query.from = filters.from;
  if (filters.to) query.to = filters.to;
  return query;
}

export function useAuditLog(
  filters: AuditFilters,
  enabled: boolean,
): UseInfiniteQueryResult<InfiniteData<AuditListResponse, string | undefined>> {
  const query = filterQuery(filters);
  return useInfiniteQuery({
    queryKey: [...AUDIT_QUERY_ROOT, query],
    queryFn: ({ pageParam }) =>
      api.request("auditList", { query: pageParam ? { ...query, cursor: pageParam } : query }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: false,
    retry: false,
  });
}
