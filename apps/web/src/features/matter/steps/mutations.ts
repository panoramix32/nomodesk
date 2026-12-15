"use client";
// Writes of the matter page's steps: completing and reopening a step, replacing the open steps of a chain, adding a
// standalone step. Separate from the Σήμερα hooks on purpose: a failure here is kept on screen (the mutation keeps its
// error until a retry succeeds or the user dismisses it) instead of a toast that disappears, and every write is followed
// by a refetch of everything cached (the matter page, the timeline, Σήμερα, the register, the client card).
import type { ApiError } from "@nomodesk/api-client";
import type {
  Chain,
  CreateActionRequest,
  MatterPageResponse,
  ReplaceChainStepsRequest,
  Step,
} from "@nomodesk/shared";
import { useMutation, useQueryClient, type QueryClient, type UseMutationResult } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { matterQueryKey } from "../queries";

export interface StepCompletion {
  complete: UseMutationResult<Step, ApiError, { actionId: string }>;
  reopen: UseMutationResult<Step, ApiError, { actionId: string }>;
}

/**
 * After any write on a matter page: every cached read is marked stale and the ones on screen are refetched. A step shows
 * on Σήμερα, the register, the client card, the calendar and the lookup as well, so nothing is picked by hand. The refetch
 * is not awaited: a read that hangs must not hold the screen on a write that already succeeded (or already failed).
 */
export function refreshEverything(queryClient: QueryClient): void {
  void queryClient.invalidateQueries();
}

/** Puts an answer that carries the whole matter page into the cache of that page (same key, same shape). */
export function storeMatterPage(queryClient: QueryClient, page: MatterPageResponse): void {
  queryClient.setQueryData(matterQueryKey(page.matter.id), page);
}

export function useStepCompletion(matterId: string): StepCompletion {
  const queryClient = useQueryClient();
  // Awaited on purpose (as before): the row only leaves its pending state once the lists show the change.
  const refresh = () => queryClient.invalidateQueries();
  const complete = useMutation<Step, ApiError, { actionId: string }>({
    mutationKey: ["step-complete", matterId],
    mutationFn: ({ actionId }) => api.request("actionComplete", { params: { actionId } }),
    onSettled: refresh,
  });
  const reopen = useMutation<Step, ApiError, { actionId: string }>({
    mutationKey: ["step-reopen", matterId],
    mutationFn: ({ actionId }) => api.request("actionReopen", { params: { actionId } }),
    onSettled: refresh,
  });
  return { complete, reopen };
}

export interface ReplaceChainVariables {
  chainId: string;
  body: ReplaceChainStepsRequest;
}

/**
 * "Τέλος επεξεργασίας": one PUT with all open steps of the chain and the version the draft was made from. The answer is
 * the chain as the server now holds it; it replaces the chain in the cached page at once, then everything is refetched.
 * A 409 (`chain.stale`) writes nothing: the caller keeps the draft and the page is refetched to show the other user's steps.
 */
export function useReplaceChain(matterId: string): UseMutationResult<Chain, ApiError, ReplaceChainVariables> {
  const queryClient = useQueryClient();
  return useMutation<Chain, ApiError, ReplaceChainVariables>({
    mutationKey: ["chain-replace", matterId],
    mutationFn: ({ chainId, body }) => api.request("chainReplaceSteps", { params: { matterId, chainId }, body }),
    onSuccess: (chain) => {
      queryClient.setQueryData<MatterPageResponse>(matterQueryKey(matterId), (page) =>
        page ? { ...page, chains: page.chains.map((existing) => (existing.id === chain.id ? chain : existing)) } : page,
      );
    },
    onSettled: () => refreshEverything(queryClient),
  });
}

/** "Προσθήκη βήματος": a standalone step on the matter. */
export function useAddStandaloneStep(matterId: string): UseMutationResult<Step, ApiError, CreateActionRequest> {
  const queryClient = useQueryClient();
  return useMutation<Step, ApiError, CreateActionRequest>({
    mutationKey: ["step-add", matterId],
    mutationFn: (body) => api.request("actionCreate", { params: { matterId }, body }),
    onSettled: () => refreshEverything(queryClient),
  });
}
