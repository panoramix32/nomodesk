"use client";
// One-click time and step completion. Nothing is guessed on the client: the server answer is the truth, every write is
// followed by a refetch, and +15′/+30′ is never disabled while a request is pending (each click is one request, the
// server adds the minutes to the step's single quick entry, so no click is lost and none is counted twice).
// All callbacks sit on the hook (they run even when the row has unmounted); per-call callbacks only run for the last call.
// Every press makes its own Idempotency-Key. A failed press keeps its key on its failure entry (failures.ts), and the retry
// of that entry sends the same key and minutes again, so a write the server committed before the answer was lost is
// answered from its stored result and recorded once. Nothing is sent again by itself.
import type { ApiError } from "@nomodesk/api-client";
import { newIdempotencyKey, type QuickTimeResponse, type Step } from "@nomodesk/shared";
import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useCallback, useMemo } from "react";
import { useAnnounce, useToast } from "@/components/shell/Toast";
import { api } from "@/lib/api";
import { describeProblem } from "@/lib/problems";
import { classifyFailure, isKeyExpired, quickFailuresOf } from "./failures";
import { useFreshEntry } from "./fresh";
import { findCachedStepTitle } from "./queries";

type QuickVariables = {
  actionId: string;
  minutes: 15 | 30;
  /** Id of the failure entry this request retries: it is removed on success and kept (not duplicated) on failure. */
  retryOf?: string;
};
/** What the request carries: the press, with the key that belongs to it. */
type QuickRequest = Omit<QuickVariables, "retryOf"> & { retryOf?: string; idempotencyKey: string; sentAt: number };
type MutateOptions = Parameters<UseMutationResult<QuickTimeResponse, ApiError, QuickRequest>["mutate"]>[1];
/** The mutation of one-click time: its callers pass the press, the hook adds the key. */
export type QuickTimeMutation = Omit<
  UseMutationResult<QuickTimeResponse, ApiError, QuickRequest>,
  "mutate" | "mutateAsync"
> & {
  mutate: (variables: QuickVariables, options?: MutateOptions) => void;
  mutateAsync: (variables: QuickVariables, options?: MutateOptions) => Promise<QuickTimeResponse>;
};
type CompleteVariables = {
  actionId: string;
  /** Runs as soon as the server accepted the completion, before the lists are refetched and the row disappears. */
  onCompleted?: () => void;
};

export function useQuickTime(): QuickTimeMutation {
  const queryClient = useQueryClient();
  const t = useTranslations("today.toast");
  const toast = useToast();
  const announce = useAnnounce();
  const { markFresh } = useFreshEntry();
  const mutation = useMutation<QuickTimeResponse, ApiError, QuickRequest>({
    mutationFn: ({ actionId, minutes, idempotencyKey }) =>
      api.request("actionQuickTime", { params: { actionId }, body: { minutes }, idempotencyKey }),
    onMutate: ({ actionId, retryOf }) => {
      if (retryOf) quickFailuresOf(queryClient).setRetrying(actionId, retryOf, true);
    },
    onSuccess: (answer, { actionId, minutes, retryOf }) => {
      // A replayed answer (the first request had been stored) is a success like any other: the entry is the same one.
      if (retryOf) quickFailuresOf(queryClient).resolve(actionId, retryOf);
      markFresh(answer.eventId);
      const title = findCachedStepTitle(queryClient, actionId);
      const message = title
        ? t("quickTitled", { minutes, code: answer.matterCode, title })
        : t("quick", { minutes, code: answer.matterCode });
      toast.show(message);
      announce(message);
    },
    // The failure is kept on the row (see failures.ts) together with the key of this press; a toast would be replaced by the next one.
    // A failed retry keeps its entry as it was: a lost answer stays unknown, a refusal stays a refusal.
    onError: (error, { actionId, minutes, retryOf, idempotencyKey, sentAt }) => {
      const store = quickFailuresOf(queryClient);
      if (retryOf) store.setRetrying(actionId, retryOf, false);
      else {
        const kind = classifyFailure(error);
        store.fail(actionId, minutes, idempotencyKey, { kind, reasonKey: kind === "refused" ? describeProblem(error).codeKey : null }, sentAt);
      }
    },
    // A step changed: Σήμερα, the matter pages and the register read it, so everything cached is refreshed.
    onSettled: () => queryClient.invalidateQueries(),
  });
  const { mutate, mutateAsync } = mutation;

  /**
   * A new press gets a new key. The retry of a failure entry takes the key and the minutes of that entry; when the entry is
   * gone (dismissed or resolved in the meantime) there is nothing to repeat, so the call counts as a new press.
   */
  const keyed = useCallback(
    (variables: QuickVariables): QuickRequest => {
      const { actionId, retryOf } = variables;
      const entry = retryOf ? quickFailuresOf(queryClient).find(actionId, retryOf) : undefined;
      if (retryOf && entry) return { actionId, minutes: entry.minutes, retryOf, idempotencyKey: entry.idempotencyKey, sentAt: entry.sentAt };
      // The key's clock starts here, where the key is made: the server's retention runs from its insert, not from the failure.
      return { actionId, minutes: variables.minutes, idempotencyKey: newIdempotencyKey(), sentAt: Date.now() };
    },
    [queryClient],
  );
  // A retry whose key the server no longer keeps is not sent: it would be recorded again (the row offers no such retry; the
  // user checks the step's total and presses +15′ or +30′ as a new press).
  const staleRetry = useCallback(
    ({ actionId, retryOf }: QuickVariables): boolean => {
      const store = quickFailuresOf(queryClient);
      const entry = retryOf ? store.find(actionId, retryOf) : undefined;
      const stale = entry !== undefined && isKeyExpired(entry, Date.now());
      // The row had not noticed yet: tell it, so it shows the expired text instead of a button that does nothing.
      if (stale) store.pokeClock();
      return stale;
    },
    [queryClient],
  );
  const send = useCallback(
    (variables: QuickVariables, options?: MutateOptions) => {
      if (!staleRetry(variables)) mutate(keyed(variables), options);
    },
    [mutate, keyed, staleRetry],
  );
  const sendAsync = useCallback(
    (variables: QuickVariables, options?: MutateOptions) =>
      staleRetry(variables) ? Promise.reject(new Error("The key of this press has expired")) : mutateAsync(keyed(variables), options),
    [mutateAsync, keyed, staleRetry],
  );
  return useMemo(() => ({ ...mutation, mutate: send, mutateAsync: sendAsync }), [mutation, send, sendAsync]);
}

export function useReopenStep(): UseMutationResult<Step, ApiError, { actionId: string }> {
  const queryClient = useQueryClient();
  const t = useTranslations("today.toast");
  const toast = useToast();
  const announce = useAnnounce();
  return useMutation<Step, ApiError, { actionId: string }>({
    mutationFn: ({ actionId }) => api.request("actionReopen", { params: { actionId } }),
    onSuccess: () => {
      toast.show(t("reopened"));
      announce(t("reopened"));
    },
    onError: () => toast.show(t("reopenFailed")),
    onSettled: () => queryClient.invalidateQueries(),
  });
}

export function useCompleteStep(): UseMutationResult<Step, ApiError, CompleteVariables> {
  const queryClient = useQueryClient();
  const t = useTranslations("today.toast");
  const toast = useToast();
  const announce = useAnnounce();
  const reopen = useReopenStep();
  return useMutation<Step, ApiError, CompleteVariables>({
    mutationFn: ({ actionId }) => api.request("actionComplete", { params: { actionId } }),
    onSuccess: (step, { onCompleted }) => {
      onCompleted?.();
      const message = t("completed", { title: step.title });
      toast.show(message, { label: t("undo"), onAction: () => reopen.mutate({ actionId: step.id }) });
      announce(message);
    },
    onError: () => toast.show(t("completeFailed")),
    onSettled: () => queryClient.invalidateQueries(),
  });
}
