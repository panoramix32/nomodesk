"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const clientCardKey = (clientId: string) => ["client", clientId] as const;

export function useClientCard(clientId: string) {
  return useQuery({
    queryKey: clientCardKey(clientId),
    queryFn: () => api.request("clientCard", { params: { clientId } }),
  });
}
