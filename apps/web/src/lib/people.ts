"use client";
// The one reader of GET /people. The cache holds the RAW answer ({ people: [...] }) under PEOPLE_LIST_KEY and every
// reader picks what it needs with `select`, so a screen that fills the cache never changes the shape for another one.
// This module is the only place that defines the key or requests the list (a repository check enforces it).
import type { PeopleListResponse, Person } from "@nomodesk/shared";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { api } from "./api";

export const PEOPLE_LIST_KEY = ["people", "list"] as const;

export interface PeopleListOptions<T> {
  /** Defaults to true; a screen that needs the list only sometimes passes its condition. */
  enabled?: boolean;
  /** How long the cached list counts as fresh, in milliseconds. */
  staleTime?: number;
  /** Picks what the reader needs out of the raw answer; the default is the list of people. */
  select?: (response: PeopleListResponse) => T;
}

const selectPeople = (response: PeopleListResponse): Person[] => response.people;

/** Active people (users and external associates), in the order of the API. */
export function usePeopleList<T = Person[]>(options: PeopleListOptions<T> = {}): UseQueryResult<T> {
  const { enabled = true, staleTime = 60_000, select } = options;
  return useQuery({
    queryKey: PEOPLE_LIST_KEY,
    queryFn: () => api.request("peopleList"),
    enabled,
    staleTime,
    select: (select ?? selectPeople) as (response: PeopleListResponse) => T,
  });
}
