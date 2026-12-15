"use client";
// Completing and reopening a step from the matter page. Separate from the Σήμερα hooks on purpose: a failure here is kept
// on the step (the mutation keeps its error until a retry succeeds or the user dismisses it) instead of a toast that
// disappears, and every write is followed by a refetch of everything cached (the matter page, the timeline, Σήμερα, the
// register). Both calls are safe to repeat on the server.
import type { ApiError } from "@nomodesk/api-client";
import type { Step } from "@nomodesk/shared";
import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface StepCompletion {
  complete: UseMutationResult<Step, ApiError, { actionId: string }>;
  reopen: UseMutationResult<Step, ApiError, { actionId: string }>;
}

export function useStepCompletion(matterId: string): StepCompletion {
  const queryClient = useQueryClient();
  // Every cached read is refreshed: a step shows on Σήμερα, the register and the client card as well.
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
