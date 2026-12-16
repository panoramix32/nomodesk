// The bound on the matter page's wait for the business date: plain dates and a notice after three seconds, a new bound for
// each retry, the plain dates replaced when the date arrives late, and no timer left behind.
import { act, renderHook } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUSINESS_DATE_WAIT_MS, useBusinessDate } from "./queries";
import { API, installDemoApi } from "../../../test/fixtures/demo-api";
import { makeTestQueryClient, TestProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";

const setImmediateNow = (run: () => void) => (globalThis as unknown as { setImmediate: (fn: () => void) => void }).setImmediate(run);

/** Lets requests settle (real immediates) while the fake clock moves forward in small steps. */
async function pump(ms: number, slice = 50): Promise<void> {
  for (let spent = 0; spent < ms; spent += slice) {
    await act(async () => {
      await new Promise<void>((resolve) => setImmediateNow(resolve));
      await vi.advanceTimersByTimeAsync(slice);
    });
  }
}

function setup() {
  installDemoApi();
  let answering = false;
  const answer = { businessDate: "2026-12-14" };
  server.use(http.get(`${API}/business-date`, () => (answering ? HttpResponse.json(answer) : new Promise<never>(() => {}))));
  const client = makeTestQueryClient();
  const hook = renderHook(() => useBusinessDate(), {
    wrapper: ({ children }) => <TestProviders client={client}>{children}</TestProviders>,
  });
  return { hook, client, answer, answerNow: () => (answering = true), hangNow: () => (answering = false) };
}

describe("business date wait on the matter page", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("is not failed before the bound, and failed once the date has been pending for the whole bound", async () => {
    const { hook } = setup();
    await pump(BUSINESS_DATE_WAIT_MS - 500);
    expect(hook.result.current).toMatchObject({ date: undefined, failed: false });
    await pump(1000);
    expect(hook.result.current).toMatchObject({ date: undefined, failed: true, retrying: false });
  });

  it("takes a date that arrives after the bound and is no longer failed", async () => {
    const { hook, answer, answerNow } = setup();
    await pump(BUSINESS_DATE_WAIT_MS + 500);
    expect(hook.result.current.failed).toBe(true);
    answerNow();
    await act(async () => hook.result.current.retry());
    await pump(500);
    expect(hook.result.current).toMatchObject({ date: answer.businessDate, failed: false });
  });

  it("starts a new bound when retry is pressed and the answer is still missing", async () => {
    const { hook } = setup();
    await pump(BUSINESS_DATE_WAIT_MS + 500);
    expect(hook.result.current.failed).toBe(true);
    await act(async () => hook.result.current.retry());
    await pump(100);
    expect(hook.result.current.failed).toBe(false);
    await pump(BUSINESS_DATE_WAIT_MS - 500);
    expect(hook.result.current.failed).toBe(false);
    await pump(1000);
    expect(hook.result.current.failed).toBe(true);
  });

  it("keeps the date and shows no notice when a later refetch hangs past the bound", async () => {
    const { hook, client, answer, answerNow, hangNow } = setup();
    answerNow();
    await pump(500);
    expect(hook.result.current).toMatchObject({ date: answer.businessDate, failed: false });
    hangNow();
    await act(async () => {
      void client.invalidateQueries({ queryKey: ["business-date"] });
    });
    await pump(BUSINESS_DATE_WAIT_MS + 1000);
    expect(hook.result.current).toMatchObject({ date: answer.businessDate, failed: false });
  });

  it("clears its timer when the page goes away and when the date arrives", async () => {
    const started: unknown[] = [];
    const cleared: unknown[] = [];
    const realSet = globalThis.setTimeout;
    const realClear = globalThis.clearTimeout;
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((handler: () => void, delay?: number, ...rest: unknown[]) => {
      const id = realSet(handler, delay, ...rest);
      if (delay === BUSINESS_DATE_WAIT_MS) started.push(id);
      return id;
    }) as unknown as typeof setTimeout);
    vi.spyOn(globalThis, "clearTimeout").mockImplementation(((id: Parameters<typeof clearTimeout>[0]) => {
      cleared.push(id);
      return realClear(id);
    }) as typeof clearTimeout);

    const first = setup();
    await pump(100);
    expect(started).toHaveLength(1);
    first.hook.unmount();
    expect(cleared).toContain(started[0]);

    const second = setup();
    second.answerNow();
    await act(async () => second.hook.result.current.retry());
    await pump(200);
    expect(second.hook.result.current.date).toBeDefined();
    expect(cleared).toContain(started[started.length - 1]);
    await pump(BUSINESS_DATE_WAIT_MS * 2);
    expect(second.hook.result.current.failed).toBe(false);
  });
});
