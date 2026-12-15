import { renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { PEOPLE_LIST_KEY, usePeopleList } from "./people";
import { API, ids, installDemoApi } from "../../test/fixtures/demo-api";
import { makeTestQueryClient, TestProviders } from "../../test/setup/render";
import { server } from "../../test/setup/server";

const wrapperFor = (client = makeTestQueryClient()) =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <TestProviders client={client}>{children}</TestProviders>;
  };

describe("people list reader (pin)", () => {
  it("is the one key of the list and caches the raw answer of GET /people", async () => {
    installDemoApi();
    expect(PEOPLE_LIST_KEY).toEqual(["people", "list"]);
    const client = makeTestQueryClient();
    const { result } = renderHook(() => usePeopleList(), { wrapper: wrapperFor(client) });
    await waitFor(() => expect(result.current.data?.length).toBeGreaterThan(0));
    const cached = client.getQueryData<{ people: { id: string }[] }>(PEOPLE_LIST_KEY);
    expect(Array.isArray(cached)).toBe(false);
    expect(cached?.people.map((person) => person.id)).toEqual(result.current.data?.map((person) => person.id));
  });

  it("lets a reader pick its own shape without changing what is cached", async () => {
    installDemoApi();
    const client = makeTestQueryClient();
    const names = renderHook(() => usePeopleList({ select: (r) => new Map(r.people.map((p) => [p.id, p.fullName] as const)) }), {
      wrapper: wrapperFor(client),
    });
    await waitFor(() => expect(names.result.current.data?.size).toBeGreaterThan(0));
    expect(names.result.current.data?.get(ids.person("MT"))).toEqual(expect.any(String));
    const plain = renderHook(() => usePeopleList(), { wrapper: wrapperFor(client) });
    await waitFor(() => expect(Array.isArray(plain.result.current.data)).toBe(true));
    expect(plain.result.current.data).toHaveLength(names.result.current.data!.size);
  });

  it("sends no request while it is disabled and one request for any number of readers", async () => {
    installDemoApi();
    let requests = 0;
    server.use(
      http.get(`${API}/people`, () => {
        requests += 1;
        return HttpResponse.json({ people: [] });
      }),
    );
    const client = makeTestQueryClient();
    const off = renderHook(() => usePeopleList({ enabled: false }), { wrapper: wrapperFor(client) });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(requests).toBe(0);
    expect(off.result.current.fetchStatus).toBe("idle");
    renderHook(() => usePeopleList(), { wrapper: wrapperFor(client) });
    renderHook(() => usePeopleList({ select: (r) => r.people.length }), { wrapper: wrapperFor(client) });
    await waitFor(() => expect(requests).toBe(1));
  });
});
