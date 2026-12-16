"use client";
// Unrecorded one-click time. A failed +15′/+30′ is billable time that is not on the timeline, so the row keeps saying so
// until the user dismisses it or retries that very entry (a toast is not enough: the next toast replaces it).
// Each failure is its own entry with its own id; nothing else clears it: a later success of the same amount may be a
// concurrent click, not a retry. The store lives next to the QueryClient, so it survives a row that unmounts and remounts.
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useMemo, useSyncExternalStore } from "react";

/**
 * What the failed press tells us. "lost": no usable answer arrived (no connection, a timeout, a 5xx), so the server may have
 * stored the write; the retry of the same press (same Idempotency-Key) is safe either way. "refused": the server answered with a
 * 4xx problem, so nothing was recorded.
 */
export type QuickFailureKind = "lost" | "refused";

/** What the caller knows of a failed press: its kind and, for a refusal, the catalogue key of the problem code. */
export interface QuickFailureOutcome {
  kind: QuickFailureKind;
  /** Key under `errors.codes` (see lib/problems.ts) of a refusal; null for a lost answer or a refusal without a code. */
  reasonKey: string | null;
}

/**
 * A failed press is "refused" only when the server answered with a 4xx problem (nothing was recorded). Everything else, a
 * network failure (status 0), a timeout (408), a 5xx or an answer that could not be read, leaves the outcome unknown.
 */
export function classifyFailure(error: unknown): QuickFailureKind {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" && status >= 400 && status < 500 && status !== 408 ? "refused" : "lost";
}

export interface QuickFailureEntry extends QuickFailureOutcome {
  id: string;
  minutes: 15 | 30;
  /**
   * The Idempotency-Key of the press that failed. A retry of this entry sends it again with the same minutes, so a write the
   * server committed before the answer was lost is answered from its stored result instead of being recorded twice.
   * It lives in memory next to the entry and is never written to browser storage, the address or a log.
   */
  idempotencyKey: string;
  /** A retry of this entry is in flight. */
  retrying: boolean;
}

/** What the row shows: the entries of one amount, with their count and summed minutes. */
export interface QuickFailureGroup extends QuickFailureOutcome {
  minutes: 15 | 30;
  count: number;
  totalMinutes: number;
  /** The entry a retry would re-send: the oldest one that is not already being retried; null when all are in flight. */
  retryEntry: QuickFailureEntry | null;
}

const NONE: readonly QuickFailureEntry[] = Object.freeze([]);

export class QuickFailureStore {
  private byAction = new Map<string, readonly QuickFailureEntry[]>();
  private listeners = new Set<() => void>();
  private counter = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  get = (actionId: string): readonly QuickFailureEntry[] => this.byAction.get(actionId) ?? NONE;

  private put(actionId: string, list: readonly QuickFailureEntry[]): void {
    if (list.length) this.byAction.set(actionId, list);
    else this.byAction.delete(actionId);
    this.listeners.forEach((listener) => listener());
  }

  fail(
    actionId: string,
    minutes: 15 | 30,
    idempotencyKey: string,
    outcome: QuickFailureOutcome = { kind: "lost", reasonKey: null },
  ): void {
    this.counter += 1;
    this.put(actionId, [
      ...this.get(actionId),
      { id: `failure-${this.counter}`, minutes, idempotencyKey, retrying: false, kind: outcome.kind, reasonKey: outcome.reasonKey },
    ]);
  }

  setRetrying(actionId: string, id: string, retrying: boolean): void {
    this.put(
      actionId,
      this.get(actionId).map((entry) => (entry.id === id ? { ...entry, retrying } : entry)),
    );
  }

  /** The entry's own retry went through: that one entry is gone. */
  resolve(actionId: string, id: string): void {
    this.put(
      actionId,
      this.get(actionId).filter((entry) => entry.id !== id),
    );
  }

  /** One entry, or undefined once it was resolved or dismissed. */
  find(actionId: string, id: string): QuickFailureEntry | undefined {
    return this.get(actionId).find((entry) => entry.id === id);
  }

  /** "Close": the user gives up the unrecorded entries of one amount; with `only`, just those of that kind and reason. */
  dismiss(actionId: string, minutes: 15 | 30, only?: QuickFailureOutcome): void {
    this.put(
      actionId,
      this.get(actionId).filter(
        (entry) => entry.minutes !== minutes || (only !== undefined && (entry.kind !== only.kind || entry.reasonKey !== only.reasonKey)),
      ),
    );
  }
}

export function groupFailures(entries: readonly QuickFailureEntry[]): QuickFailureGroup[] {
  const groups: QuickFailureGroup[] = [];
  // One group per amount, kind and reason: a lost answer and a refusal are told apart, and each refusal says its own reason.
  for (const minutes of [15, 30] as const) {
    for (const kind of ["lost", "refused"] as const) {
      const ofKind = entries.filter((entry) => entry.minutes === minutes && entry.kind === kind);
      for (const reasonKey of new Set(ofKind.map((entry) => entry.reasonKey))) {
        const own = ofKind.filter((entry) => entry.reasonKey === reasonKey);
        groups.push({
          minutes,
          kind,
          reasonKey,
          count: own.length,
          totalMinutes: minutes * own.length,
          retryEntry: own.find((entry) => !entry.retrying) ?? null,
        });
      }
    }
  }
  return groups;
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

export function useQuickFailures(actionId: string): { groups: QuickFailureGroup[]; dismiss: (group: QuickFailureGroup) => void } {
  const store = quickFailuresOf(useQueryClient());
  const entries = useSyncExternalStore(
    store.subscribe,
    () => store.get(actionId),
    () => NONE,
  );
  const groups = useMemo(() => groupFailures(entries), [entries]);
  return { groups, dismiss: (group) => store.dismiss(actionId, group.minutes, { kind: group.kind, reasonKey: group.reasonKey }) };
}
