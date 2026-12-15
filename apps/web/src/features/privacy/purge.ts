// After a client deletion nothing of that client may be drawn from the browser's cache again. Instead of naming every
// query that could hold the client (a list that misses the next new screen), every cached query is dropped except the
// few roots that by construction hold no client data. Those screens read again on their next visit.
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { draftsOf, editDraftKey, matterDraftKey } from "@/features/composer/drafts";

/**
 * Query roots that hold no client data and stay cached: the signed-in person, the public config, the people list,
 * categories, templates and the person's calendar-feed status.
 */
export const KEEP_ROOTS: readonly string[] = ["me", "config", "people", "categories", "templates", "calendar-feed"];

const rootOf = (key: QueryKey): unknown => key[0];

/** The keys only this client's pages use: its card, and the page and timeline of each of its matters. */
export function clientOwnKeys(clientId: string, matterIds: readonly string[]): QueryKey[] {
  return [["client", clientId], ...matterIds.flatMap((id) => [["matter", id], ["timeline", id]])];
}

export interface DeletedClient {
  clientId: string;
  /** Active and archived matters of the client, as the card showed them. */
  matterIds: readonly string[];
  /** The signed-in person (drafts belong to a person). */
  ownerId: string | undefined;
}

/**
 * Drops every query except the kept roots and the client card itself, which the card on screen still observes until
 * the page is left (dropping it under a mounted observer would make it read the deleted client again). Unsaved
 * composer drafts written on the client's matters go as well.
 */
export function purgeAfterClientDeletion(queryClient: QueryClient, deleted: DeletedClient): void {
  const card: QueryKey = ["client", deleted.clientId];
  void queryClient.cancelQueries({ predicate: (query) => !KEEP_ROOTS.includes(String(rootOf(query.queryKey))) });
  queryClient.removeQueries({
    predicate: (query) => {
      const key = query.queryKey;
      if (KEEP_ROOTS.includes(String(rootOf(key)))) return false;
      return !(key.length === card.length && key[0] === card[0] && key[1] === card[1]);
    },
  });
  forgetDrafts(queryClient, deleted);
}

/** Once the client's page is gone: its own keys, which nothing observes any more. */
export function dropClientPages(queryClient: QueryClient, clientId: string, matterIds: readonly string[]): void {
  for (const queryKey of clientOwnKeys(clientId, matterIds)) queryClient.removeQueries({ queryKey, exact: true });
}

function forgetDrafts(queryClient: QueryClient, { matterIds, ownerId }: DeletedClient): void {
  const drafts = draftsOf(queryClient);
  const matters = new Set(matterIds);
  for (const matterId of matters) {
    drafts.clear(matterDraftKey(matterId));
    for (const eventId of drafts.editedEventIds(matterId, ownerId)) drafts.clear(editDraftKey(eventId));
  }
  // The Today composer keeps at most one draft per person; it goes when it was written on one of these matters.
  for (let guard = 0; guard < matters.size + 1; guard += 1) {
    const today = drafts.findToday(ownerId);
    if (!today || !matters.has(today.meta.matterId)) break;
    drafts.clear(today.key);
  }
}
