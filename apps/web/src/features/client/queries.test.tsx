import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PEOPLE_LIST_KEY, usePeopleNames } from "./queries";
import { installDemoApi, ids } from "../../../test/fixtures/demo-api";
import { makeTestQueryClient, TestProviders } from "../../../test/setup/render";

describe("people list cache contract (pin)", () => {
  it("client reader uses the shared key, caches the raw answer of GET /people and selects a name map", async () => {
    installDemoApi();
    expect(PEOPLE_LIST_KEY).toEqual(["people", "list"]);
    const client = makeTestQueryClient();
    const { result } = renderHook(() => usePeopleNames(), {
      wrapper: ({ children }) => <TestProviders client={client}>{children}</TestProviders>,
    });
    await waitFor(() => expect(result.current.size).toBeGreaterThan(0));
    expect(result.current.get(ids.person("MT"))).toEqual(expect.any(String));
    const cached = client.getQueryData<{ people: { id: string }[] }>(PEOPLE_LIST_KEY);
    expect(Array.isArray(cached)).toBe(false);
    expect(cached?.people).toHaveLength(result.current.size);
  });
});
