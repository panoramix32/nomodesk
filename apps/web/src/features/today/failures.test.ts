// Builder tests of the failure store: each failed press keeps its own key until it is retried successfully or dismissed.
import { describe, expect, it } from "vitest";
import { QuickFailureStore, groupFailures } from "./failures";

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
