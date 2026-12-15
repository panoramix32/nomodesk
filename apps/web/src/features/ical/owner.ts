"use client";
// Whose feed URL is in memory. The panel follows the person in the "me" cache, as the composer's stores do
// (features/composer/owner.ts): a URL belongs to the person who created it, and when the person changes, or goes away
// after having been known, the panel drops it. This does not depend on a reload or on the shell unmounting the page.
import type { MeResponse } from "@nomodesk/shared";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { ME_QUERY_KEY } from "@/lib/me";

/** The person in the cache now, or undefined when none is known. Reads the cache only, never fetches. */
export function personIdOf(queryClient: QueryClient): string | undefined {
  return queryClient.getQueryData<MeResponse>(ME_QUERY_KEY)?.person.id;
}

/** Calls `onChange` whenever the "me" query changes. Returns the unsubscribe function. */
export function subscribePerson(queryClient: QueryClient, onChange: () => void): () => void {
  return queryClient.getQueryCache().subscribe((event) => {
    const key = event.query.queryKey;
    if (key.length === 1 && key[0] === ME_QUERY_KEY[0]) onChange();
  });
}

/**
 * True when private state held for `previous` must be dropped now that `next` is signed in: a different person, or none
 * after one was known. A first person (none known before) is just remembered.
 */
export function ownerChanged(previous: string | undefined, next: string | undefined): boolean {
  return previous !== undefined && next !== previous;
}

/** The signed-in person's id; calls `onChange` when it changes from a known person to another one or to none. */
export function usePersonBinding(onChange: () => void): string | undefined {
  const queryClient = useQueryClient();
  const subscribe = useCallback((notify: () => void) => subscribePerson(queryClient, notify), [queryClient]);
  const read = useCallback(() => personIdOf(queryClient), [queryClient]);
  const personId = useSyncExternalStore(subscribe, read, () => undefined);

  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });
  const known = useRef<string | undefined>(undefined);
  // Before paint: what the panel held for the person before is dropped before the screen shows the person now.
  useLayoutEffect(() => {
    if (ownerChanged(known.current, personId)) onChangeRef.current();
    known.current = personId;
  }, [personId]);
  return personId;
}
