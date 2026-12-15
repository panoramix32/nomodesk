import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it } from "vitest";
import { ME_QUERY_KEY } from "@/lib/me";
import { draftsOf, editDraftKey, matterDraftKey, todayDraftKey } from "./drafts";
import { resetUnloadGuard, unloadGuardActive } from "./unloadGuard";

afterEach(() => resetUnloadGuard());

const hint = { code: "C-1", title: "Matter", clientName: "Client" };
const A = "person-a";
const B = "person-b";

function signedIn(id: string | null): QueryClient {
  const client = new QueryClient();
  if (id) client.setQueryData(ME_QUERY_KEY, { person: { id } });
  return client;
}

describe("draft store", () => {
  it("keeps a snapshot only while the form holds something, and gives it back by key", () => {
    const store = draftsOf(signedIn(A));
    store.set(matterDraftKey("m1"), { n: 1 }, true, A);
    expect(store.get(matterDraftKey("m1"), A)).toEqual({ n: 1 });
    expect(store.has(editDraftKey("e1"), A)).toBe(false);
    store.set(matterDraftKey("m1"), { n: 2 }, false, A);
    expect(store.has(matterDraftKey("m1"), A)).toBe(false);
  });

  it("has one store per QueryClient", () => {
    const one = signedIn(A);
    const other = signedIn(A);
    draftsOf(one).set("k", 1, true, A);
    expect(draftsOf(one)).toBe(draftsOf(one));
    expect(draftsOf(other).has("k", A)).toBe(false);
  });

  it("finds the Today draft of the person with where it was opened, and no matter or edit draft", () => {
    const store = draftsOf(signedIn(A));
    store.set(matterDraftKey("m1"), {}, true, A);
    store.set(editDraftKey("e1"), {}, true, A);
    expect(store.findToday(A)).toBeUndefined();
    store.set(todayDraftKey("m2", "a1"), {}, true, A, { today: { matterId: "m2", actionId: "a1", hint } });
    expect(store.findToday(A)).toEqual({ key: "today:m2:a1", meta: { matterId: "m2", actionId: "a1", hint } });
    expect(store.findToday(B)).toBeUndefined();
  });

  it("holds the unload guard while any draft is kept and lets go with the last one", () => {
    const store = draftsOf(signedIn(A));
    expect(unloadGuardActive()).toBe(false);
    store.set("a", 1, true, A);
    store.set("b", 1, true, A);
    expect(unloadGuardActive()).toBe(true);
    store.clear("a");
    expect(unloadGuardActive()).toBe(true);
    store.set("b", 1, false, A);
    expect(unloadGuardActive()).toBe(false);
  });
});

describe("draft store and the signed-in person", () => {
  it("returns nothing, and drops the entry, for another person", () => {
    const store = draftsOf(signedIn(A));
    store.set("k", { n: 1 }, true, A);
    expect(store.get("k", B)).toBeUndefined();
    expect(unloadGuardActive()).toBe(false);
    expect(store.get("k", A)).toBeUndefined();
  });

  it("returns nothing when no person is known, and stores nothing for no person", () => {
    const store = draftsOf(signedIn(A));
    store.set("k", { n: 1 }, true, A);
    expect(store.get("k", undefined)).toBeUndefined();
    store.set("other", { n: 1 }, true, undefined);
    expect(store.has("other", A)).toBe(false);
  });

  it("is emptied when the person in the cache changes or becomes unknown", () => {
    const client = signedIn(A);
    const store = draftsOf(client);
    store.set("k", { n: 1 }, true, A);
    client.setQueryData(ME_QUERY_KEY, { person: { id: B } });
    expect(unloadGuardActive()).toBe(false);
    expect(store.has("k", B)).toBe(false);

    store.set("k", { n: 1 }, true, B);
    client.removeQueries({ queryKey: ME_QUERY_KEY });
    expect(unloadGuardActive()).toBe(false);
    client.setQueryData(ME_QUERY_KEY, { person: { id: B } });
    expect(store.has("k", B)).toBe(false);
  });

  it("keeps the drafts when the same person is read again", () => {
    const client = signedIn(A);
    const store = draftsOf(client);
    store.set("k", { n: 1 }, true, A);
    client.setQueryData(ME_QUERY_KEY, { person: { id: A, extra: true } });
    expect(store.get("k", A)).toEqual({ n: 1 });
  });
});
