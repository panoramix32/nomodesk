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

/**
 * The people list is cached as the RAW answer of GET /people ({ people: [...] }) under this key, and every reader picks
 * what it needs with `select`. The matter feature reads the same key with the same queryFn (features/matter/queries.ts):
 * one cached shape per key, so a client card followed by a matter page (or the other way round) shares one fetch.
 * Both files pin the key and the shape in their tests; change them together.
 */
export const PEOPLE_LIST_KEY = ["people", "list"] as const;

const NO_NAMES: ReadonlyMap<string, string> = new Map();

/** Active people, to put a name on a matter's lead (the card carries only the person id). Optional: a failure hides the name. */
export function usePeopleNames(): ReadonlyMap<string, string> {
  const query = useQuery({
    queryKey: PEOPLE_LIST_KEY,
    queryFn: () => api.request("peopleList"),
    staleTime: 5 * 60_000,
    select: (response) => new Map(response.people.map((person) => [person.id, person.fullName] as const)),
  });
  return query.data ?? NO_NAMES;
}
