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

/** Active people, to put a name on a matter's lead (the card carries only the person id). Optional: a failure hides the name. */
export function usePeopleNames() {
  const query = useQuery({
    queryKey: ["people"],
    queryFn: () => api.request("peopleList"),
    staleTime: 5 * 60_000,
  });
  const names = new Map<string, string>();
  for (const person of query.data?.people ?? []) names.set(person.id, person.fullName);
  return names;
}
