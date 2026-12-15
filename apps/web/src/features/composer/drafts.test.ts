import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it } from "vitest";
import { draftsOf, editDraftKey, matterDraftKey, todayDraftKey } from "./drafts";
import { resetUnloadGuard, unloadGuardActive } from "./unloadGuard";

afterEach(() => resetUnloadGuard());

const hint = { code: "C-1", title: "Matter", clientName: "Client" };

describe("draft store", () => {
  it("keeps a snapshot only while the form holds something, and gives it back by key", () => {
    const store = draftsOf(new QueryClient());
    store.set(matterDraftKey("m1"), { n: 1 }, true);
    expect(store.get(matterDraftKey("m1"))).toEqual({ n: 1 });
    expect(store.has(editDraftKey("e1"))).toBe(false);
    store.set(matterDraftKey("m1"), { n: 2 }, false);
    expect(store.has(matterDraftKey("m1"))).toBe(false);
  });

  it("has one store per QueryClient", () => {
    const one = new QueryClient();
    const other = new QueryClient();
    draftsOf(one).set("k", 1, true);
    expect(draftsOf(one)).toBe(draftsOf(one));
    expect(draftsOf(other).has("k")).toBe(false);
  });

  it("finds the Today draft with where it was opened, and no matter or edit draft", () => {
    const store = draftsOf(new QueryClient());
    store.set(matterDraftKey("m1"), {}, true);
    store.set(editDraftKey("e1"), {}, true);
    expect(store.findToday()).toBeUndefined();
    store.set(todayDraftKey("m2", "a1"), {}, true, { matterId: "m2", actionId: "a1", hint });
    expect(store.findToday()).toEqual({ key: "today:m2:a1", meta: { matterId: "m2", actionId: "a1", hint } });
  });

  it("holds the unload guard while any draft is kept and lets go with the last one", () => {
    const store = draftsOf(new QueryClient());
    expect(unloadGuardActive()).toBe(false);
    store.set("a", 1, true);
    store.set("b", 1, true);
    expect(unloadGuardActive()).toBe(true);
    store.clear("a");
    expect(unloadGuardActive()).toBe(true);
    store.set("b", 1, false);
    expect(unloadGuardActive()).toBe(false);
  });
});
