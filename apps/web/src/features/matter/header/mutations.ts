"use client";
// Matter-level writes: edit (title, counterparty, lead, people, Dropbox, rate), archive and reopen. Every answer is the
// whole matter page: it replaces the cached page at once, then every cached read is refetched (the register, the client
// card, Σήμερα and the lookup show the title, the lead and whether the matter is active).
import type { ApiError } from "@nomodesk/api-client";
import type { MatterPageResponse, UpdateMatterRequest } from "@nomodesk/shared";
import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { refreshEverything, storeMatterPage } from "../steps/mutations";

type PageMutation<V = void> = UseMutationResult<MatterPageResponse, ApiError, V>;

export function useUpdateMatter(matterId: string): PageMutation<UpdateMatterRequest> {
  const queryClient = useQueryClient();
  return useMutation<MatterPageResponse, ApiError, UpdateMatterRequest>({
    mutationKey: ["matter-update", matterId],
    mutationFn: (body) => api.request("matterUpdate", { params: { matterId }, body }),
    onSuccess: (page) => storeMatterPage(queryClient, page),
    onSettled: () => refreshEverything(queryClient),
  });
}

export function useArchiveMatter(matterId: string): PageMutation {
  const queryClient = useQueryClient();
  return useMutation<MatterPageResponse, ApiError, void>({
    mutationKey: ["matter-archive", matterId],
    mutationFn: () => api.request("matterArchive", { params: { matterId } }),
    onSuccess: (page) => storeMatterPage(queryClient, page),
    onSettled: () => refreshEverything(queryClient),
  });
}

export function useReopenMatter(matterId: string): PageMutation {
  const queryClient = useQueryClient();
  return useMutation<MatterPageResponse, ApiError, void>({
    mutationKey: ["matter-reopen", matterId],
    mutationFn: () => api.request("matterReopen", { params: { matterId } }),
    onSuccess: (page) => storeMatterPage(queryClient, page),
    onSettled: () => refreshEverything(queryClient),
  });
}
