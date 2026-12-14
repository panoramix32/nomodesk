"use client";
// Unrecorded one-click time. A failed +15′/+30′ is billable time that is not on the timeline, so the row keeps saying so
// until the user dismisses it or a retry of the same amount succeeds (a toast is not enough: the next toast replaces it).
// The store lives next to the QueryClient (not in a component), so it survives a row that unmounts and remounts.
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

export interface QuickFailure {
  minutes: 15 | 30;
  /** How many clicks of this amount failed and are still unrecorded. */
  count: number;
}

const NONE: readonly QuickFailure[] = Object.freeze([]);

export class QuickFailureStore {
  private byAction = new Map<string, readonly QuickFailure[]>();
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  get = (actionId: string): readonly QuickFailure[] => this.byAction.get(actionId) ?? NONE;

  private put(actionId: string, list: readonly QuickFailure[]): void {
    if (list.length) this.byAction.set(actionId, list);
    else this.byAction.delete(actionId);
    this.listeners.forEach((listener) => listener());
  }

  fail(actionId: string, minutes: 15 | 30): void {
    const list = this.get(actionId);
    const next = list.some((f) => f.minutes === minutes)
      ? list.map((f) => (f.minutes === minutes ? { ...f, count: f.count + 1 } : f))
      : [...list, { minutes, count: 1 }].sort((a, b) => a.minutes - b.minutes);
    this.put(actionId, next);
  }

  /** A retry of this amount went through: one earlier failure of the same amount is made good. */
  succeed(actionId: string, minutes: 15 | 30): void {
    const list = this.get(actionId);
    if (!list.some((f) => f.minutes === minutes)) return;
    this.put(
      actionId,
      list.flatMap((f) => (f.minutes !== minutes ? [f] : f.count > 1 ? [{ ...f, count: f.count - 1 }] : [])),
    );
  }

  dismiss(actionId: string, minutes: 15 | 30): void {
    this.put(
      actionId,
      this.get(actionId).filter((f) => f.minutes !== minutes),
    );
  }
}

const stores = new WeakMap<QueryClient, QuickFailureStore>();

export function quickFailuresOf(queryClient: QueryClient): QuickFailureStore {
  let store = stores.get(queryClient);
  if (!store) {
    store = new QuickFailureStore();
    stores.set(queryClient, store);
  }
  return store;
}

export function useQuickFailures(actionId: string): { failures: readonly QuickFailure[]; dismiss: (minutes: 15 | 30) => void } {
  const store = quickFailuresOf(useQueryClient());
  const failures = useSyncExternalStore(
    store.subscribe,
    () => store.get(actionId),
    () => NONE,
  );
  return { failures, dismiss: (minutes) => store.dismiss(actionId, minutes) };
}
