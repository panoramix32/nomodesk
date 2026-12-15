import type { MatterPageResponse } from "@nomodesk/shared";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { invalidateAfterEventWrite } from "./invalidate";

const state = (client: QueryClient, key: readonly unknown[]) => client.getQueryState(key);

describe("invalidateAfterEventWrite", () => {
  it("refreshes the timeline, the page, Today, the register and the client's card of that matter, and nothing else", async () => {
    const client = new QueryClient();
    client.setQueryData(["matter", "m1"], { client: { id: "c1" } } as MatterPageResponse);
    const shown: (readonly unknown[])[] = [
      ["timeline", "m1"],
      ["matter", "m1"],
      ["today", "office"],
      ["today", "me"],
      ["register", "client", null],
      ["client", "c1"],
    ];
    const untouched: (readonly unknown[])[] = [
      ["timeline", "m2"],
      ["matter", "m2"],
      ["client", "c2"],
      ["people", "list"],
      ["me"],
      ["lookup", "x"],
    ];
    for (const key of [...shown, ...untouched]) client.setQueryData(key, key.join("/"));
    client.setQueryData(["matter", "m1"], { client: { id: "c1" } } as MatterPageResponse);

    await invalidateAfterEventWrite(client, "m1");

    for (const key of shown) expect(state(client, key)?.isInvalidated, key.join("/")).toBe(true);
    for (const key of untouched) expect(state(client, key)?.isInvalidated, key.join("/")).toBe(false);
  });

  it("refreshes every client card when the matter page is not cached (the client is unknown)", async () => {
    const client = new QueryClient();
    client.setQueryData(["client", "c1"], "card");
    client.setQueryData(["client", "c2"], "card");
    await invalidateAfterEventWrite(client, "m1");
    expect(state(client, ["client", "c1"])?.isInvalidated).toBe(true);
    expect(state(client, ["client", "c2"])?.isInvalidated).toBe(true);
  });
});
