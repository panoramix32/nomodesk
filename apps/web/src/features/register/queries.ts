"use client";
// Reads of the register screen. The business date comes from the API (GET /today answers with the Athens date), so a
// browser with a wrong clock or time zone cannot mark a step overdue; the browser date is only the fallback while that
// answer is loading or failed.
import { todayInAthens, type RegisterQuery } from "@nomodesk/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const OFFICE_TODAY_KEY = ["office-today"] as const;

export function useRegister(groupBy: "client" | "category", categoryId: string | null) {
  const query: RegisterQuery = categoryId ? { groupBy, categoryId } : { groupBy };
  return useQuery({
    queryKey: ["register", groupBy, categoryId],
    queryFn: () => api.request("register", { query }),
    // Switching grouping or category keeps the previous answer on screen until the new one arrives.
    placeholderData: keepPreviousData,
  });
}

/** The office-wide Σήμερα answer: its date, and the numbers behind the register's "N βήματα σήμερα" link. */
export function useOfficeToday() {
  return useQuery({
    queryKey: OFFICE_TODAY_KEY,
    queryFn: () => api.request("today", { query: { scope: "office" } }),
  });
}

/** The business date: from the API when known, else the browser clock read in Athens time. */
export function useBusinessDate(): string {
  const { data } = useOfficeToday();
  return data?.date ?? todayInAthens(new Date());
}
