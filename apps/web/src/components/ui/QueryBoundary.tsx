"use client";
import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ErrorState } from "./ErrorState";
import { Skeleton } from "./Skeleton";

export interface QueryBoundaryProps<T> {
  query: UseQueryResult<T>;
  /** True when the loaded data means "nothing here" (an empty list). Without it there is no empty state. */
  empty?: (data: T) => boolean;
  emptyState?: ReactNode;
  children: (data: T) => ReactNode;
}

/**
 * The loading, error and empty states of every screen that reads data: a skeleton while the request is pending (never
 * the empty message), an error state with the request id and a retry button when it failed, the empty state only for a
 * loaded and empty answer, and the content otherwise.
 */
export function QueryBoundary<T>({ query, empty, emptyState, children }: QueryBoundaryProps<T>) {
  if (query.isPending) return <Skeleton />;
  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />;
  }
  if (empty?.(query.data)) return <>{emptyState ?? null}</>;
  return <>{children(query.data)}</>;
}
