"use client";
// The signed-in person (GET /me). AuthGate and the shell read it through this hook; a 401 means "not signed in".
import type { MeResponse } from "@nomodesk/shared";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { api } from "./api";

export const ME_QUERY_KEY = ["me"] as const;

export function useMe(): UseQueryResult<MeResponse> {
  return useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: () => api.request("me"),
    staleTime: 60_000,
  });
}
