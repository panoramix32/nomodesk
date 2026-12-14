"use client";
// One-click time and step completion. Nothing is guessed on the client: the server answer is the truth, every write is
// followed by a refetch, and +15′/+30′ is never disabled while a request is pending (each click is one request, the
// server adds the minutes to the step's single quick entry, so no click is lost and none is counted twice).
// All callbacks sit on the hook (they run even when the row has unmounted); per-call callbacks only run for the last call.
import type { ApiError } from "@nomodesk/api-client";
import type { QuickTimeResponse, Step } from "@nomodesk/shared";
import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useAnnounce, useToast } from "@/components/shell/Toast";
import { api } from "@/lib/api";
import { quickFailuresOf } from "./failures";
import { useFreshEntry } from "./fresh";
import { findCachedStepTitle } from "./queries";

type QuickVariables = {
  actionId: string;
  minutes: 15 | 30;
  /** Id of the failure entry this request retries: it is removed on success and kept (not duplicated) on failure. */
  retryOf?: string;
};
type CompleteVariables = {
  actionId: string;
  /** Runs as soon as the server accepted the completion, before the lists are refetched and the row disappears. */
  onCompleted?: () => void;
};

export function useQuickTime(): UseMutationResult<QuickTimeResponse, ApiError, QuickVariables> {
  const queryClient = useQueryClient();
  const t = useTranslations("today.toast");
  const toast = useToast();
  const announce = useAnnounce();
  const { markFresh } = useFreshEntry();
  return useMutation<QuickTimeResponse, ApiError, QuickVariables>({
    mutationFn: ({ actionId, minutes }) => api.request("actionQuickTime", { params: { actionId }, body: { minutes } }),
    onMutate: ({ actionId, retryOf }) => {
      if (retryOf) quickFailuresOf(queryClient).setRetrying(actionId, retryOf, true);
    },
    onSuccess: (answer, { actionId, minutes, retryOf }) => {
      if (retryOf) quickFailuresOf(queryClient).resolve(actionId, retryOf);
      markFresh(answer.eventId);
      const title = findCachedStepTitle(queryClient, actionId);
      const message = title
        ? t("quickTitled", { minutes, code: answer.matterCode, title })
        : t("quick", { minutes, code: answer.matterCode });
      toast.show(message);
      announce(message);
    },
    // The failure is kept on the row (see failures.ts); a toast would be replaced by the next one.
    onError: (_error, { actionId, minutes, retryOf }) => {
      const store = quickFailuresOf(queryClient);
      if (retryOf) store.setRetrying(actionId, retryOf, false);
      else store.fail(actionId, minutes);
    },
    // A step changed: Σήμερα, the matter pages and the register read it, so everything cached is refreshed.
    onSettled: () => queryClient.invalidateQueries(),
  });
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
