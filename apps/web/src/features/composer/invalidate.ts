"use client";
// After an entry is written (created, changed, deleted, or a file added to it) every screen that shows it reads again:
// the matter's timeline and page (time totals, steps), Σήμερα (steps and "logged today"), the register (last entry,
// next step) and the card of the matter's client (its folder cards). Nothing else is refreshed.
import type { MatterPageResponse } from "@nomodesk/shared";
import type { QueryClient } from "@tanstack/react-query";
import { clientCardKey } from "@/features/client/queries";
import { matterQueryKey, timelineQueryKey } from "@/features/matter/queries";
import { REGISTER_QUERY_KEY } from "@/features/register/queries";
import { TODAY_QUERY_ROOT } from "@/features/today/queries";

export function invalidateAfterEventWrite(queryClient: QueryClient, matterId: string): Promise<unknown> {
  const clientId = queryClient.getQueryData<MatterPageResponse>(matterQueryKey(matterId))?.client.id;
  const keys = [
    timelineQueryKey(matterId),
    matterQueryKey(matterId),
    TODAY_QUERY_ROOT,
    REGISTER_QUERY_KEY,
    // Without the matter page in the cache the client is unknown: every client card is read again on its next visit.
    clientId ? clientCardKey(clientId) : (["client"] as const),
  ];
  return Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
