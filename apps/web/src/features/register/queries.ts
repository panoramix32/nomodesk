"use client";
// Reads of the register screen. The business date is the API's (GET /today answers with the Athens civil date, SPEC 2.5):
// the browser clock is never used for what is overdue, due today or due tomorrow.
import type { RegisterQuery } from "@nomodesk/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const OFFICE_TODAY_KEY = ["office-today"] as const;
/** Prefix of every register read: invalidate it after a matter is opened, edited or archived. */
export const REGISTER_QUERY_KEY = ["register"] as const;

export function useRegister(groupBy: "client" | "category", categoryId: string | null) {
  const query: RegisterQuery = categoryId ? { groupBy, categoryId } : { groupBy };
  return useQuery({
    queryKey: [...REGISTER_QUERY_KEY, groupBy, categoryId],
    queryFn: () => api.request("register", { query }),
    // Switching grouping or category keeps the previous answer on screen until the new one arrives.
    placeholderData: keepPreviousData,
  });
}

/** The office-wide Σήμερα answer: its date, and the numbers behind the register's step-count link. */
export function useOfficeToday() {
  return useQuery({
    queryKey: OFFICE_TODAY_KEY,
    queryFn: () => api.request("today", { query: { scope: "office" } }),
    // A failed date is retried by the notice's button, not by every observer that mounts.
    retryOnMount: false,
  });
}

/** The business date from the API, or undefined while it is loading or when the call failed. */
export function useBusinessDate(): string | undefined {
  return useOfficeToday().data?.date;
}
