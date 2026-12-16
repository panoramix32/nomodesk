import { focusManager } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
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

describe("business date reader across midnight", () => {
  afterEach(() => {
    vi.useRealTimers();
    focusManager.setFocused(undefined);
  });

  it("asks again when the window regains focus after the stale time and shows the new date", async () => {
    installDemoApi();
    let date = "2026-12-14";
    let asked = 0;
    server.use(
      http.get(`${API}/business-date`, () => {
        asked += 1;
        return HttpResponse.json({ businessDate: date });
      }),
    );
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-14T21:55:00Z") });
    const client = makeTestQueryClient();
    const { result, unmount } = renderHook(() => useBusinessDateQuery(), { wrapper: wrapperFor(client) });
    await waitFor(() => expect(result.current.data?.businessDate).toBe("2026-12-14"));
    expect(asked).toBe(1);

    // The page stays open past midnight in Athens; the tab is hidden and comes back.
    date = "2026-12-15";
    vi.setSystemTime(new Date("2026-12-14T22:05:00Z"));
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    await waitFor(() => expect(result.current.data?.businessDate).toBe("2026-12-15"));
    expect(asked).toBe(2);
    // Gone before the focus state is reset, so no refetch of this page reaches the next test.
    unmount();
  });

  it("does not ask again on a return to the window while the cached date is still fresh", async () => {
    installDemoApi();
    let asked = 0;
    server.use(
      http.get(`${API}/business-date`, () => {
        asked += 1;
        return HttpResponse.json({ businessDate: "2026-12-14" });
      }),
    );
    const client = makeTestQueryClient();
    const { result } = renderHook(() => useBusinessDateQuery(), { wrapper: wrapperFor(client) });
    await waitFor(() => expect(result.current.data).toBeDefined());
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(asked).toBe(1);
  });
});
