"use client";
// The writes of the templates section and what they refresh. The list is the shared `["templates","list"]` (Νέος φάκελος
// reads the same key and the same shape); the mutation keys live under the `settings` root. Every write ends with an exact
// invalidation of the list, so the screen shows what the API stored and Νέος φάκελος offers it.
import type { ApiError } from "@nomodesk/api-client";
import type { SaveTemplateRequest, Template, TemplateListResponse } from "@nomodesk/shared";
import { useMutation, useQueryClient, type QueryClient, type UseMutationResult } from "@tanstack/react-query";
import { CATEGORIES_QUERY_KEY, TEMPLATES_QUERY_KEY } from "@/features/new-matter/queries";
import { api } from "@/lib/api";
import { ME_QUERY_KEY } from "@/lib/me";

const ROOT = ["settings", "templates"] as const;

export function refreshTemplates(queryClient: QueryClient): Promise<unknown> {
  return queryClient.invalidateQueries({ queryKey: TEMPLATES_QUERY_KEY, exact: true });
}

/** The list as the API holds it right now, whatever the cache says (used before a replace and after an unknown outcome). */
export function fetchFreshTemplates(queryClient: QueryClient): Promise<TemplateListResponse> {
  return queryClient.fetchQuery({
    queryKey: TEMPLATES_QUERY_KEY,
    queryFn: () => api.request("templatesList", {}),
    staleTime: 0,
  });
}

/** A refusal for lack of rights means the role changed under an open page; an archived category means the picker is stale. */
function refreshAfterRefusal(queryClient: QueryClient, error: ApiError): void {
  if (error.status === 403) void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
  if (error.status === 400) void queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY, exact: true });
  if (error.status === 404 || error.status === 409) void refreshTemplates(queryClient);
}

export function useCreateTemplate(): UseMutationResult<Template, ApiError, SaveTemplateRequest> {
  const queryClient = useQueryClient();
  return useMutation<Template, ApiError, SaveTemplateRequest>({
    mutationKey: [...ROOT, "create"],
    mutationFn: (body) => api.request("templateCreate", { body }),
    onSuccess: () => refreshTemplates(queryClient),
    onError: (error) => refreshAfterRefusal(queryClient, error),
  });
}

export function useSaveTemplate(templateId: string): UseMutationResult<Template, ApiError, SaveTemplateRequest> {
  const queryClient = useQueryClient();
  return useMutation<Template, ApiError, SaveTemplateRequest>({
    mutationKey: [...ROOT, "save", templateId],
    mutationFn: (body) => api.request("templateSave", { params: { templateId }, body }),
    onSuccess: () => refreshTemplates(queryClient),
    onError: (error) => refreshAfterRefusal(queryClient, error),
  });
}

export function useReviewTemplate(templateId: string): UseMutationResult<Template, ApiError, void> {
  const queryClient = useQueryClient();
  return useMutation<Template, ApiError, void>({
    mutationKey: [...ROOT, "review", templateId],
    mutationFn: () => api.request("templateReview", { params: { templateId } }),
    onSuccess: () => refreshTemplates(queryClient),
    onError: (error) => refreshAfterRefusal(queryClient, error),
  });
}

export function useArchiveTemplate(templateId: string): UseMutationResult<unknown, ApiError, void> {
  const queryClient = useQueryClient();
  return useMutation<unknown, ApiError, void>({
    mutationKey: [...ROOT, "archive", templateId],
    mutationFn: () => api.request("templateArchive", { params: { templateId } }),
    onSuccess: () => refreshTemplates(queryClient),
    onError: (error) => refreshAfterRefusal(queryClient, error),
  });
}
