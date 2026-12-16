// Builder tests of the failure store: each failed press keeps its own key until it is retried successfully or dismissed.
import { describe, expect, it } from "vitest";
import { QuickFailureStore, classifyFailure, groupFailures } from "./failures";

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
