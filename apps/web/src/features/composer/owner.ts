"use client";
// Whose work is in memory. Drafts, files waiting to go up and the record of an unsent entry belong to the person who
// was signed in when they were made. The stores listen to the person in the cache (GET /me): when it changes, or goes
// away after having been known (a session that ended while the page stayed open), everything is dropped. This holds
// whatever the shell does around sign-in: it does not depend on a reload.
import type { MeResponse } from "@nomodesk/shared";
import type { QueryClient } from "@tanstack/react-query";
import { ME_QUERY_KEY } from "@/lib/me";

/** The person in the cache now, or undefined when none is known. */
export function personIdOf(queryClient: QueryClient): string | undefined {
  return queryClient.getQueryData<MeResponse>(ME_QUERY_KEY)?.person.id;
}

/** Calls `onChange` with the person now, and again whenever the "me" query changes (for the life of the client). */
export function watchPerson(queryClient: QueryClient, onChange: (personId: string | undefined) => void): void {
  onChange(personIdOf(queryClient));
  queryClient.getQueryCache().subscribe((event) => {
    const key = event.query.queryKey;
    if (key.length === 1 && key[0] === ME_QUERY_KEY[0]) onChange(personIdOf(queryClient));
  });
}

/**
 * Follows the person for a store: `current` is the one the store holds work of. A different person, or none after one was
 * known, means the store is emptied; a first person is just remembered.
 */
export class OwnerWatch {
  private current: string | undefined;

  constructor(private readonly empty: () => void) {}

  bind = (personId: string | undefined): void => {
    if (this.current !== undefined && personId !== this.current) this.empty();
    this.current = personId;
  };
}
