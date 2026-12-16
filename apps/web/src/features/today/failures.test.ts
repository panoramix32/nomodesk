// Builder tests of the failure store: each failed press keeps its own key until it is retried successfully or dismissed.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KEY_RETENTION_MS, KEY_SAFETY_MARGIN_MS, KEY_TRUSTED_MS, QuickFailureStore, classifyFailure, groupFailures, isKeyExpired, quickFailuresOf, useQuickFailures } from "./failures";

describe("the keys kept by the failure store", () => {
  it("keeps one key per failed press, so two failures of the same amount have two keys", () => {
    const store = new QuickFailureStore();
    store.fail("a", 15, "key-one-0123456789");
    store.fail("a", 15, "key-two-0123456789");
    const [first, second] = store.get("a");
    expect(first?.idempotencyKey).toBe("key-one-0123456789");
    expect(second?.idempotencyKey).toBe("key-two-0123456789");
    expect(groupFailures(store.get("a"))[0]?.retryEntry?.idempotencyKey).toBe("key-one-0123456789");
  });

  it("keeps the key through a retry that fails again and drops it with the entry", () => {
    const store = new QuickFailureStore();
    store.fail("a", 30, "key-one-0123456789");
    const id = store.get("a")[0]!.id;
    store.setRetrying("a", id, true);
    store.setRetrying("a", id, false);
    expect(store.find("a", id)?.idempotencyKey).toBe("key-one-0123456789");
    store.resolve("a", id);
    expect(store.find("a", id)).toBeUndefined();
  });

  it("forgets the keys of a dismissed amount and keeps those of the other amount", () => {
    const store = new QuickFailureStore();
    store.fail("a", 15, "key-one-0123456789");
    store.fail("a", 30, "key-two-0123456789");
    store.dismiss("a", 15);
    expect(store.get("a").map((entry) => entry.idempotencyKey)).toEqual(["key-two-0123456789"]);
  });
});

describe("telling a lost answer from a refusal", () => {
  it("calls a 4xx a refusal and everything else a lost answer", () => {
    expect(classifyFailure({ status: 409 })).toBe("refused");
    expect(classifyFailure({ status: 422 })).toBe("refused");
    expect(classifyFailure({ status: 408 })).toBe("lost");
    expect(classifyFailure({ status: 500 })).toBe("lost");
    expect(classifyFailure({ status: 503 })).toBe("lost");
    expect(classifyFailure({ status: 0 })).toBe("lost");
    expect(classifyFailure(new Error("boom"))).toBe("lost");
  });

  it("groups lost and refused entries of one amount apart, and each refusal reason apart", () => {
    const store = new QuickFailureStore();
    store.fail("a", 15, "key-one-0123456789");
    store.fail("a", 15, "key-two-0123456789", { kind: "refused", reasonKey: "matter_archived" });
    store.fail("a", 15, "key-three-012345678", { kind: "refused", reasonKey: "not_found" });
    expect(groupFailures(store.get("a")).map((g) => [g.minutes, g.kind, g.reasonKey, g.count])).toEqual([
      [15, "lost", null, 1],
      [15, "refused", "matter_archived", 1],
      [15, "refused", "not_found", 1],
    ]);
  });

  it("dismisses only the group asked for", () => {
    const store = new QuickFailureStore();
    store.fail("a", 15, "key-one-0123456789");
    store.fail("a", 15, "key-two-0123456789", { kind: "refused", reasonKey: "not_found" });
    store.dismiss("a", 15, { kind: "refused", reasonKey: "not_found" });
    expect(store.get("a").map((entry) => entry.kind)).toEqual(["lost"]);
  });
});

describe("the retention of the key of a lost answer", () => {
  const T0 = 1_800_000_000_000;

  it("keeps a lost entry with the same key and the same send time when its retry fails again", () => {
    const store = new QuickFailureStore();
    store.fail("a", 15, "key-one-0123456789", undefined, T0);
    const id = store.get("a")[0]!.id;
    store.setRetrying("a", id, true);
    store.setRetrying("a", id, false);
    const entry = store.find("a", id)!;
    expect(entry.kind).toBe("lost");
    expect(entry.idempotencyKey).toBe("key-one-0123456789");
    expect(entry.sentAt).toBe(T0);
    const [group] = groupFailures(store.get("a"), T0 + 1000);
    expect(group).toMatchObject({ kind: "lost", expired: false });
    expect(group?.retryEntry?.idempotencyKey).toBe("key-one-0123456789");
  });

  it("keeps the retention at 24 hours, as the server does", () => {
    expect(KEY_RETENTION_MS).toBe(24 * 60 * 60 * 1000);
  });

  it("keeps a margin of 10 minutes under the retention, counted from the press", () => {
    expect(KEY_SAFETY_MARGIN_MS).toBe(10 * 60 * 1000);
    expect(KEY_TRUSTED_MS).toBe(KEY_RETENTION_MS - KEY_SAFETY_MARGIN_MS);
  });

  it("expires a lost entry at the retention time less the margin, from the press, and never a refusal", () => {
    const lost = { kind: "lost" as const, sentAt: T0 };
    expect(isKeyExpired(lost, T0 + KEY_TRUSTED_MS - 1)).toBe(false);
    expect(isKeyExpired(lost, T0 + KEY_TRUSTED_MS)).toBe(true);
    expect(isKeyExpired(lost, T0 + KEY_TRUSTED_MS)).toBe(true);
    expect(isKeyExpired({ kind: "refused", sentAt: T0 }, T0 + 10 * KEY_RETENTION_MS)).toBe(false);
  });

  it("offers no retry for an expired group and keeps it apart from a fresh one of the same amount", () => {
    const store = new QuickFailureStore();
    store.fail("a", 15, "key-old-0123456789012", undefined, T0);
    store.fail("a", 15, "key-new-0123456789012", undefined, T0 + KEY_TRUSTED_MS);
    const groups = groupFailures(store.get("a"), T0 + KEY_TRUSTED_MS + 5);
    expect(groups.map((g) => [g.expired, g.count, g.retryEntry?.idempotencyKey ?? null])).toEqual([
      [false, 1, "key-new-0123456789012"],
      [true, 1, null],
    ]);
  });

  it("dismisses only the expired group when asked for the expired one", () => {
    const store = new QuickFailureStore();
    store.fail("a", 15, "key-old-0123456789012", undefined, T0);
    store.fail("a", 15, "key-new-0123456789012", undefined, T0 + KEY_TRUSTED_MS);
    store.dismiss("a", 15, { kind: "lost", reasonKey: null, expired: true }, T0 + KEY_TRUSTED_MS + 5);
    expect(store.get("a").map((entry) => entry.idempotencyKey)).toEqual(["key-new-0123456789012"]);
  });
});

describe("a row left open past the retention of the key", () => {
  afterEach(() => vi.useRealTimers());

  it("turns its group to expired by itself when the time has passed, without any other event", () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-12-16T09:00:00Z"));
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: queryClient }, children);
    const { result } = renderHook(() => useQuickFailures("a"), { wrapper });
    act(() => quickFailuresOf(queryClient).fail("a", 30, "key-one-0123456789"));
    expect(result.current.groups.map((g) => g.expired)).toEqual([false]);
    expect(result.current.groups[0]?.retryEntry).not.toBeNull();

    act(() => void vi.advanceTimersByTime(KEY_TRUSTED_MS - 1000));
    expect(result.current.groups.map((g) => g.expired)).toEqual([false]);

    act(() => void vi.advanceTimersByTime(1100));
    expect(result.current.groups.map((g) => g.expired)).toEqual([true]);
    expect(result.current.groups[0]?.retryEntry).toBeNull();
  });

  it("re-reads the clock when the window gets focus back, as after a sleeping laptop wakes", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-16T09:00:00Z"));
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: queryClient }, children);
    const { result } = renderHook(() => useQuickFailures("a"), { wrapper });
    act(() => quickFailuresOf(queryClient).fail("a", 15, "key-one-0123456789"));
    expect(result.current.groups.map((g) => g.expired)).toEqual([false]);
    vi.setSystemTime(Date.now() + KEY_TRUSTED_MS + 1000);
    expect(result.current.groups.map((g) => g.expired)).toEqual([false]);
    act(() => void window.dispatchEvent(new Event("focus")));
    expect(result.current.groups.map((g) => g.expired)).toEqual([true]);
  });
});
