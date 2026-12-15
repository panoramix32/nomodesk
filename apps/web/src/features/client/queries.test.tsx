import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PEOPLE_LIST_KEY } from "@/lib/people";
import { clientCardKey, useClientCard } from "./queries";
import { ids, installDemoApi } from "../../../test/fixtures/demo-api";
import { makeTestQueryClient, TestProviders } from "../../../test/setup/render";

describe("client card read", () => {
  it("caches the answer of GET /clients/:id under its own key, with the lead's name and the business date, and leaves the people list alone", async () => {
    const api = installDemoApi();
    const client = makeTestQueryClient();
    const { result } = renderHook(() => useClientCard(ids.client("c1")), {
      wrapper: ({ children }) => <TestProviders client={client}>{children}</TestProviders>,
    });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(client.getQueryData(clientCardKey(ids.client("c1")))).toBe(result.current.data);
    expect(result.current.data?.businessDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(result.current.data?.activeMatters.every((matter) => matter.leadName !== "")).toBe(true);
    expect(client.getQueryData(PEOPLE_LIST_KEY)).toBeUndefined();
    expect(api.calls.filter((call) => call.path === "/people")).toHaveLength(0);
  });
});
