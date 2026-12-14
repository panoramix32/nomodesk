"use client";
// One-click time and step completion. Nothing is guessed on the client: the server answer is the truth, every write is
// followed by a refetch, and +15′/+30′ is never disabled while a request is pending (each click is one request, the
// server adds the minutes to the step's single quick entry, so no click is lost and none is counted twice).
import type { ApiError } from "@nomodesk/api-client";
import type { QuickTimeResponse, Step } from "@nomodesk/shared";
import { useMutation, useQueryClient, type QueryClient, type UseMutationResult } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useAnnounce, useToast } from "@/components/shell/Toast";
import { api } from "@/lib/api";
import { useFreshEntry } from "./fresh";
import { findCachedStepTitle } from "./queries";

/** A step changed: Σήμερα, the matter pages and the register read it, so everything cached is refreshed. */
const refresh = (queryClient: QueryClient) => queryClient.invalidateQueries();

const reopenRequest = (queryClient: QueryClient, actionId: string): Promise<Step> =>
  api.request("actionReopen", { params: { actionId } }).then(async (step) => {
    await refresh(queryClient);
    return step;
  });

export function useQuickTime(): UseMutationResult<QuickTimeResponse, ApiError, { actionId: string; minutes: 15 | 30 }> {
  const queryClient = useQueryClient();
  const t = useTranslations("today.toast");
  const toast = useToast();
  const announce = useAnnounce();
  const { markFresh } = useFreshEntry();
  return useMutation<QuickTimeResponse, ApiError, { actionId: string; minutes: 15 | 30 }>({
    mutationFn: ({ actionId, minutes }) => api.request("actionQuickTime", { params: { actionId }, body: { minutes } }),
    onSuccess: (answer, { actionId, minutes }) => {
      markFresh(answer.eventId);
      const title = findCachedStepTitle(queryClient, actionId);
      const message = title
        ? t("quickTitled", { minutes, code: answer.matterCode, title })
        : t("quick", { minutes, code: answer.matterCode });
      toast.show(message);
      announce(message);
    },
    onError: () => toast.show(t("quickFailed")),
    onSettled: () => refresh(queryClient),
  });
}

export function useCompleteStep(): UseMutationResult<Step, ApiError, { actionId: string }> {
  const queryClient = useQueryClient();
  const t = useTranslations("today.toast");
  const toast = useToast();
  const announce = useAnnounce();
  return useMutation<Step, ApiError, { actionId: string }>({
    mutationFn: ({ actionId }) => api.request("actionComplete", { params: { actionId } }),
    onSuccess: (step) => {
      const message = t("completed", { title: step.title });
      toast.show(message, {
        label: t("undo"),
        onAction: () => {
          reopenRequest(queryClient, step.id).then(
            () => {
              toast.show(t("reopened"));
              announce(t("reopened"));
            },
            () => toast.show(t("reopenFailed")),
          );
        },
      });
      announce(message);
    },
    onError: () => toast.show(t("completeFailed")),
    onSettled: () => refresh(queryClient),
  });
}

export function useReopenStep(): UseMutationResult<Step, ApiError, { actionId: string }> {
  const queryClient = useQueryClient();
  const t = useTranslations("today.toast");
  const toast = useToast();
  const announce = useAnnounce();
  return useMutation<Step, ApiError, { actionId: string }>({
    mutationFn: ({ actionId }) => reopenRequest(queryClient, actionId),
    onSuccess: () => {
      toast.show(t("reopened"));
      announce(t("reopened"));
    },
    onError: () => toast.show(t("reopenFailed")),
  });
}
