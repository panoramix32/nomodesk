"use client";
// The one reader of GET /register. Its answer carries the business date (the Athens civil date, SPEC 2.5) and the office's
// due counts, so the screen never asks GET /today or the browser clock for what is overdue, due today or due tomorrow.
import type { RegisterQuery, RegisterResponse } from "@nomodesk/shared";
import { keepPreviousData, useQuery, type UseQueryResult } from "@tanstack/react-query";
import { api } from "@/lib/api";

/** Prefix of every register read: invalidate it after a matter is opened, edited or archived. */
export const REGISTER_QUERY_KEY = ["register"] as const;

export function useRegister(groupBy: "client" | "category", categoryId: string | null): UseQueryResult<RegisterResponse> {
  const query: RegisterQuery = categoryId ? { groupBy, categoryId } : { groupBy };
  return useQuery({
    queryKey: [...REGISTER_QUERY_KEY, groupBy, categoryId],
    queryFn: () => api.request("register", { query }),
    // Switching grouping or category keeps the previous answer on screen until the new one arrives.
    placeholderData: keepPreviousData,
  });
}
