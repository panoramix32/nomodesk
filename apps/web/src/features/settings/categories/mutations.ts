"use client";
// The writes of the categories section and what they refresh. Query keys: the list is the shared `["categories","list"]`
// (one key, one cached shape: Νέος φάκελος reads it too); the mutation keys live under the `settings` root.
import type { ApiError } from "@nomodesk/api-client";
import type { Category, CreateCategoryRequest, UpdateCategoryRequest } from "@nomodesk/shared";
import { useMutation, useQueryClient, type QueryClient, type UseMutationResult } from "@tanstack/react-query";
import { CATEGORIES_QUERY_KEY, TEMPLATES_QUERY_KEY } from "@/features/new-matter/queries";
import { api } from "@/lib/api";
import { ME_QUERY_KEY } from "@/lib/me";

export const SETTINGS_QUERY_ROOT = ["settings"] as const;

/** The list of this section and the pickers of Νέος φάκελος (categories and, by category, templates) read again. */
export function refreshAfterCategoryWrite(queryClient: QueryClient): Promise<unknown> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY, exact: true }),
    queryClient.invalidateQueries({ queryKey: TEMPLATES_QUERY_KEY, exact: true }),
  ]);
}

/** A refusal for lack of rights means the role changed under an open page: read the role again so the controls go. */
function refreshRoleOnForbidden(queryClient: QueryClient, error: ApiError): void {
  if (error.status === 403) void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
}

export function useCreateCategory(): UseMutationResult<Category, ApiError, CreateCategoryRequest> {
  const queryClient = useQueryClient();
  return useMutation<Category, ApiError, CreateCategoryRequest>({
    mutationKey: [...SETTINGS_QUERY_ROOT, "category-create"],
    mutationFn: (body) => api.request("categoryCreate", { body }),
    onSuccess: () => refreshAfterCategoryWrite(queryClient),
    onError: (error) => refreshRoleOnForbidden(queryClient, error),
  });
}

export function useUpdateCategory(categoryId: string): UseMutationResult<Category, ApiError, UpdateCategoryRequest> {
  const queryClient = useQueryClient();
  return useMutation<Category, ApiError, UpdateCategoryRequest>({
    mutationKey: [...SETTINGS_QUERY_ROOT, "category-update", categoryId],
    mutationFn: (body) => api.request("categoryUpdate", { params: { categoryId }, body }),
    onSuccess: () => refreshAfterCategoryWrite(queryClient),
    onError: (error) => refreshRoleOnForbidden(queryClient, error),
  });
}
