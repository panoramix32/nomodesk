"use client";
// Public flags of the deployment from GET /config. This hook is the only reader of `demoMode` and `mailEnabled`:
// nothing else in the web app may infer them (from the environment, from a user, or from the build).
import type { PublicConfigResponse } from "@nomodesk/shared";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { api } from "./api";

export const CONFIG_QUERY_KEY = ["config"] as const;

export function usePublicConfig(): UseQueryResult<PublicConfigResponse> {
  return useQuery({
    queryKey: CONFIG_QUERY_KEY,
    queryFn: () => api.request("config"),
    staleTime: 5 * 60_000,
  });
}
