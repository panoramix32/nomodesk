import { renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { BUSINESS_DATE_QUERY_KEY, BUSINESS_DATE_STALE_MS, useBusinessDateQuery } from "./business-date";
import { API, installDemoApi } from "../../test/fixtures/demo-api";
import { makeTestQueryClient, TestProviders } from "../../test/setup/render";
import { server } from "../../test/setup/server";

const wrapperFor = (client = makeTestQueryClient()) =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <TestProviders client={client}>{children}</TestProviders>;
  };

describe("business date reader (pin)", () => {
  it("is the one key and caches the raw answer of GET /business-date", async () => {
    installDemoApi();
    expect(BUSINESS_DATE_QUERY_KEY).toEqual(["business-date"]);
    const client = makeTestQueryClient();
    const { result } = renderHook(() => useBusinessDateQuery(), { wrapper: wrapperFor(client) });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(client.getQueryData(BUSINESS_DATE_QUERY_KEY)).toEqual({ businessDate: result.current.data?.businessDate });
    expect(result.current.data?.businessDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("counts the cached date as fresh for at most a minute, so a page left open across midnight takes the new one", () => {
    expect(BUSINESS_DATE_STALE_MS).toBeLessThanOrEqual(60_000);
    expect(BUSINESS_DATE_STALE_MS).toBeGreaterThan(0);
  });

  it("sends one request for any number of readers and never asks GET /today", async () => {
    installDemoApi();
    const asked: string[] = [];
    server.use(
      http.get(`${API}/business-date`, () => {
        asked.push("/business-date");
        return HttpResponse.json({ businessDate: "2026-12-14" });
      }),
      http.get(`${API}/today`, () => {
        asked.push("/today");
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    const client = makeTestQueryClient();
    const first = renderHook(() => useBusinessDateQuery(), { wrapper: wrapperFor(client) });
    const second = renderHook(() => useBusinessDateQuery(), { wrapper: wrapperFor(client) });
    await waitFor(() => expect(first.result.current.data?.businessDate).toBe("2026-12-14"));
    await waitFor(() => expect(second.result.current.data?.businessDate).toBe("2026-12-14"));
    expect(asked).toEqual(["/business-date"]);
  });
});
