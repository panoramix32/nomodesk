"use client";
// Unrecorded one-click time. A failed +15′/+30′ is billable time that is not on the timeline, so the row keeps saying so
// until the user dismisses it or retries that very entry (a toast is not enough: the next toast replaces it).
// Each failure is its own entry with its own id; nothing else clears it: a later success of the same amount may be a
// concurrent click, not a retry. The store lives next to the QueryClient, so it survives a row that unmounts and remounts.
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { IDEMPOTENCY_TTL_HOURS } from "@nomodesk/shared";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

/**
 * How long the server keeps an Idempotency-Key and its stored answer (SPEC section 4.2, 24 hours; the constant is the API's).
 * Counted in elapsed time from the moment the press was sent (the server's clock starts at its insert, never later than
 * the failure is noticed), not in business dates. Past it, a repeated key is a new write.
 */
export const KEY_RETENTION_MS = IDEMPOTENCY_TTL_HOURS * 60 * 60 * 1000;

/**
 * Taken off the retention before the row stops trusting a key: it covers the latency of the request, timer slack and small
 * steps of the browser clock, so the row never offers a retry at the very edge of what the server still remembers.
 */
export const KEY_SAFETY_MARGIN_MS = 10 * 60 * 1000;

/** How long after the press the row still promises that a retry is counted once. */
export const KEY_TRUSTED_MS = KEY_RETENTION_MS - KEY_SAFETY_MARGIN_MS;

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
  /** When the press was sent (epoch milliseconds, the browser clock): the server keeps the key for `KEY_RETENTION_MS` from about here. */
  sentAt: number;
  /** A retry of this entry is in flight. */
  retrying: boolean;
}

/** What the row shows: the entries of one amount, with their count and summed minutes. */
export interface QuickFailureGroup extends QuickFailureOutcome {
  minutes: 15 | 30;
  /**
   * A lost answer older than the retention of its key: the server may have stored the press, but a retry would no longer be
   * recognised and would be written again, so the group has no retry entry and the row tells the user to check the total.
   */
  expired: boolean;
  count: number;
  totalMinutes: number;
  /** The entry a retry would re-send: the oldest one that is not already being retried; null when all are in flight. */
  retryEntry: QuickFailureEntry | null;
}

const NONE: readonly QuickFailureEntry[] = Object.freeze([]);

/** True for a lost answer whose key the server no longer keeps. A refusal recorded nothing, so it never expires. */
export function isKeyExpired(entry: Pick<QuickFailureEntry, "kind" | "sentAt">, now: number): boolean {
  return entry.kind === "lost" && now - entry.sentAt >= KEY_TRUSTED_MS;
}

export class QuickFailureStore {
  private byAction = new Map<string, readonly QuickFailureEntry[]>();
  private listeners = new Set<() => void>();
  private counter = 0;
  private clockListeners = new Set<() => void>();

  /** Asks every row that shows this store to re-read the clock (a refused expired retry, a window that woke up). */
  pokeClock = (): void => this.clockListeners.forEach((listener) => listener());

  onClock = (listener: () => void): (() => void) => {
    this.clockListeners.add(listener);
    return () => void this.clockListeners.delete(listener);
  };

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
    sentAt: number = Date.now(),
  ): void {
    this.counter += 1;
    this.put(actionId, [
      ...this.get(actionId),
      { id: `failure-${this.counter}`, minutes, idempotencyKey, sentAt, retrying: false, kind: outcome.kind, reasonKey: outcome.reasonKey },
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

  /**
   * "Close": the user gives up the unrecorded entries of one amount; with `only`, just those of that kind and reason (and,
   * when `expired` is given, just those whose key is, or is not, past its retention at `now`).
   */
  dismiss(actionId: string, minutes: 15 | 30, only?: QuickFailureOutcome & { expired?: boolean }, now: number = Date.now()): void {
    this.put(
      actionId,
      this.get(actionId).filter(
        (entry) =>
          entry.minutes !== minutes ||
          (only !== undefined &&
            (entry.kind !== only.kind ||
              entry.reasonKey !== only.reasonKey ||
              (only.expired !== undefined && isKeyExpired(entry, now) !== only.expired))),
      ),
    );
  }
}

export function groupFailures(entries: readonly QuickFailureEntry[], now: number = Date.now()): QuickFailureGroup[] {
  const groups: QuickFailureGroup[] = [];
  // One group per amount, kind, reason and expiry: a lost answer and a refusal are told apart, each refusal says its own
  // reason, and a lost answer past the retention of its key is not mixed with one a retry still covers.
  for (const minutes of [15, 30] as const) {
    for (const kind of ["lost", "refused"] as const) {
      const ofKind = entries.filter((entry) => entry.minutes === minutes && entry.kind === kind);
      for (const reasonKey of new Set(ofKind.map((entry) => entry.reasonKey))) {
        for (const expired of [false, true]) {
          const own = ofKind.filter((entry) => entry.reasonKey === reasonKey && isKeyExpired(entry, now) === expired);
          if (!own.length) continue;
          groups.push({
            minutes,
            kind,
            reasonKey,
            expired,
            count: own.length,
            totalMinutes: minutes * own.length,
            retryEntry: expired ? null : (own.find((entry) => !entry.retrying) ?? null),
          });
        }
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

/**
 * The clock of a row with failures. It wakes the row at the moment the next lost answer passes the retention of its key (a
 * timer set to that moment), and again when the tab becomes visible or the window gets focus (a sleeping laptop or
 * a background tab may have held the timer back), or when a refused retry asks for it, so a tab that simply stays open changes its text without any other event.
 */
function useKeyClock(store: QuickFailureStore, entries: readonly QuickFailureEntry[]): number {
  const [clock, setClock] = useState(() => ({ now: Date.now() }));
  useEffect(() => {
    const refresh = () => setClock({ now: Date.now() });
    const now = Date.now();
    const pending = entries.filter((entry) => entry.kind === "lost" && !isKeyExpired(entry, now));
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (pending.length) {
      const wait = Math.min(...pending.map((entry) => entry.sentAt + KEY_TRUSTED_MS - now));
      // A little late rather than early: a timer that fires a few milliseconds before the deadline would find nothing changed.
      timer = setTimeout(refresh, Math.max(wait, 0) + 50);
    }
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    // A laptop woken with the tab still visible fires no visibilitychange, but the window gets focus back.
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", refresh);
    const stopClock = store.onClock(refresh);
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", refresh);
      stopClock();
    };
  }, [store, entries, clock]);
  // The entries may be newer than the last tick (a failure just happened): never read a clock older than the entries.
  return Math.max(clock.now, ...entries.map((entry) => entry.sentAt));
}

export function useQuickFailures(actionId: string): { groups: QuickFailureGroup[]; dismiss: (group: QuickFailureGroup) => void } {
  const store = quickFailuresOf(useQueryClient());
  const entries = useSyncExternalStore(
    store.subscribe,
    () => store.get(actionId),
    () => NONE,
  );
  const now = useKeyClock(store, entries);
  const groups = useMemo(() => groupFailures(entries, now), [entries, now]);
  return {
    groups,
    dismiss: (group) => store.dismiss(actionId, group.minutes, { kind: group.kind, reasonKey: group.reasonKey, expired: group.expired }, now),
  };
}
