"use client";
// "Ημερομηνίες αναφοράς": set or correct the named dates of a matter. The server recomputes the dates of the open steps that
// hang on them (never the browser); its answer is the whole matter page, which replaces the cached page at once, and then
// every cached read is refetched (Σήμερα, the register, the calendar show those dates as well).
import type { ApiError } from "@nomodesk/api-client";
import type { MatterPageResponse, SetAnchorDatesRequest } from "@nomodesk/shared";
import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { matterQueryKey } from "../queries";
import { refreshEverything, storeMatterPage } from "../steps/mutations";

export interface AnchorDatesResult {
  before: MatterPageResponse | undefined;
  after: MatterPageResponse;
}

export function useSetAnchorDates(matterId: string): UseMutationResult<AnchorDatesResult, ApiError, SetAnchorDatesRequest> {
  const queryClient = useQueryClient();
  return useMutation<AnchorDatesResult, ApiError, SetAnchorDatesRequest>({
    mutationKey: ["anchor-dates", matterId],
    mutationFn: async (body) => {
      // The page as it was shown when the user pressed save: what the changed dates are compared with.
      const before = queryClient.getQueryData<MatterPageResponse>(matterQueryKey(matterId));
      return { before, after: await api.request("matterAnchorDates", { params: { matterId }, body }) };
    },
    onSuccess: ({ after }) => storeMatterPage(queryClient, after),
    onSettled: () => refreshEverything(queryClient),
  });
}

export interface ChangedStepDate {
  id: string;
  title: string;
  from: string | null;
  to: string | null;
}

/** The steps whose date differs between two answers of the page, in the order of the new page. */
export function changedStepDates(before: MatterPageResponse | undefined, after: MatterPageResponse): ChangedStepDate[] {
  const previous = new Map<string, string | null>();
  for (const step of [...(before?.chains.flatMap((chain) => chain.steps) ?? []), ...(before?.standaloneSteps ?? [])]) {
    previous.set(step.id, step.dueOn);
  }
  const changed: ChangedStepDate[] = [];
  for (const step of [...after.chains.flatMap((chain) => chain.steps), ...after.standaloneSteps]) {
    if (previous.has(step.id) && previous.get(step.id) !== step.dueOn) {
      changed.push({ id: step.id, title: step.title, from: previous.get(step.id) ?? null, to: step.dueOn });
    }
  }
  return changed;
}
