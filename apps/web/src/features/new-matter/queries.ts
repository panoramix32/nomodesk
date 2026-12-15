"use client";
// The reads of the new-matter screen. One key, one cached shape: each hook caches the raw answer. The people list comes from
// lib/people.ts, the business date from the matter page's `useBusinessDate`.
import type { CategoryListResponse, ClientListResponse, NextCodeResponse, TemplateListResponse } from "@nomodesk/shared";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const CATEGORIES_QUERY_KEY = ["categories", "list"] as const;
export const TEMPLATES_QUERY_KEY = ["templates", "list"] as const;
export const CLIENTS_QUERY_KEY = ["clients", "list"] as const;
export const NEXT_CODE_QUERY_KEY = ["matters", "next-code"] as const;

export function useCategories(): UseQueryResult<CategoryListResponse> {
  return useQuery({ queryKey: CATEGORIES_QUERY_KEY, queryFn: () => api.request("categoriesList") });
}

/** Every active template with its steps and named dates (the preview is built from them). */
export function useTemplates(): UseQueryResult<TemplateListResponse> {
  return useQuery({ queryKey: TEMPLATES_QUERY_KEY, queryFn: () => api.request("templatesList", {}) });
}

export function useClientList(): UseQueryResult<ClientListResponse> {
  return useQuery({ queryKey: CLIENTS_QUERY_KEY, queryFn: () => api.request("clientsList") });
}

/**
 * The code the next matter would get. It reserves nothing: a colleague may open a matter first, so the screen labels it a
 * preview and the code that counts is the one in the answer of the write.
 */
export function useNextCode(): UseQueryResult<NextCodeResponse> {
  return useQuery({
    queryKey: NEXT_CODE_QUERY_KEY,
    queryFn: () => api.request("matterNextCode"),
    // Always fresh when the screen opens.
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}
