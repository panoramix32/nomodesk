import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { draftsOf, editDraftKey, matterDraftKey, todayDraftKey } from "@/features/composer/drafts";
import { KEEP_ROOTS, clientOwnKeys, dropClientPages, purgeAfterClientDeletion } from "./purge";

const CLIENT = "client-1";
const MATTERS = ["matter-1", "matter-2"];

function seeded(): QueryClient {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const keys = [
    ["me"],
    ["config"],
    ["people", "list"],
    ["categories", "list"],
    ["templates", "list"],
    ["calendar-feed", "person-1"],
    ["client", CLIENT],
    ["client", "client-2"],
    ["matter", "matter-1"],
    ["timeline", "matter-1"],
    ["matter", "matter-9"],
    ["register", "client", null],
    ["today", "office"],
    ["lookup", "abc"],
    ["clients", "list"],
    ["clients", "duplicates", "abc"],
    ["finance", "statement"],
    ["finance", "invoices"],
    ["calendar", "range", "2026-12-01", "2026-12-31"],
    ["practice", "summary"],
    ["settings", "audit"],
  ];
  for (const key of keys) client.setQueryData(key, { cached: true });
  // The signed-in person, in the shape the drafts store reads to know whose drafts it holds.
  client.setQueryData(["me"], { person: { id: "person-1" } });
  return client;
}

const cachedKeys = (client: QueryClient) => client.getQueryCache().getAll().map((query) => JSON.stringify(query.queryKey));

describe("purgeAfterClientDeletion", () => {
  it("drops every query except the kept roots and the card still on screen", () => {
    const client = seeded();
    purgeAfterClientDeletion(client, { clientId: CLIENT, matterIds: MATTERS, ownerId: "person-1" });
    expect(cachedKeys(client).sort()).toEqual(
      [
        '["me"]',
        '["config"]',
        '["people","list"]',
        '["categories","list"]',
        '["templates","list"]',
        '["calendar-feed","person-1"]',
        `["client","${CLIENT}"]`,
      ].sort(),
    );
    expect(KEEP_ROOTS).not.toContain("client");
  });

  it("removes the unsaved drafts written on the client's matters and keeps the others", () => {
    const client = seeded();
    const drafts = draftsOf(client);
    drafts.set(matterDraftKey("matter-1"), { note: "a" }, true, "person-1");
    drafts.set(editDraftKey("event-1"), { note: "b" }, true, "person-1", { matterId: "matter-2" });
    drafts.set(todayDraftKey("matter-2", "action-1"), { note: "c" }, true, "person-1", {
      today: { matterId: "matter-2", actionId: "action-1", hint: { code: "X", title: "T", clientName: "N" } },
    });
    drafts.set(matterDraftKey("matter-9"), { note: "d" }, true, "person-1");

    purgeAfterClientDeletion(client, { clientId: CLIENT, matterIds: MATTERS, ownerId: "person-1" });

    expect(drafts.has(matterDraftKey("matter-1"), "person-1")).toBe(false);
    expect(drafts.has(editDraftKey("event-1"), "person-1")).toBe(false);
    expect(drafts.has(todayDraftKey("matter-2", "action-1"), "person-1")).toBe(false);
    expect(drafts.has(matterDraftKey("matter-9"), "person-1")).toBe(true);
    drafts.clearAll();
  });
});

describe("dropClientPages", () => {
  it("removes the card, the matter pages and the timelines of the client only", () => {
    const client = seeded();
    dropClientPages(client, CLIENT, MATTERS);
    const left = cachedKeys(client);
    for (const key of clientOwnKeys(CLIENT, MATTERS)) expect(left).not.toContain(JSON.stringify(key));
    expect(left).toContain('["client","client-2"]');
    expect(left).toContain('["matter","matter-9"]');
  });
});
