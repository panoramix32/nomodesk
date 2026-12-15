// Client card and matter page share one QueryClient, as they do in the app when the user opens a card and then a matter.
// The people list has one reader module (lib/people.ts) and one cached shape under its key; the client card no longer
// reads it (the lead's name is in its own answer), so the matter page is the one that fills and reuses it.
import type { QueryClient } from "@tanstack/react-query";
import { renderHook, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { ClientCard } from "../client/ClientCard";
import { MatterScreen } from "./MatterScreen";
import { PEOPLE_LIST_KEY } from "@/lib/people";
import { usePeopleDirectory } from "./queries";
import {
  API,
  clientCardResponse,
  ids,
  installDemoApi,
  matterByCode,
  matterPageResponse,
  personName,
} from "../../../test/fixtures/demo-api";
import { nav } from "../../../test/fixtures/route";
import { makeTestQueryClient, renderWithProviders, TestProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const OPEN = matterByCode("\u03A6-2026/033");
type Page = ReturnType<typeof matterPageResponse>;

function servePage(patch: (page: Page) => Page) {
  server.use(http.get(`${API}/matters/${ids.matter(OPEN.id)}`, () => HttpResponse.json(patch(matterPageResponse(OPEN.id)))));
}
const mapSteps = (page: Page, change: (step: Page["standaloneSteps"][number]) => Page["standaloneSteps"][number]): Page => ({
  ...page,
  chains: page.chains.map((chain) => ({ ...chain, steps: chain.steps.map(change) })),
  standaloneSteps: page.standaloneSteps.map(change),
});

/** Every step owner is one of the matter's own people: the directory request stays disabled. */
const ownersListed = (page: Page): Page => mapSteps(page, (step) => ({ ...step, ownerPersonId: page.people[0]!.id }));

function leadOfFirstActiveMatter(clientKey: string) {
  const summary = clientCardResponse(clientKey).activeMatters[0]!;
  return { name: personName(matterByCode(summary.code).lead) };
}

function openMatter(client: QueryClient) {
  nav.params = { matterId: ids.matter(OPEN.id) };
  return renderWithProviders(<MatterScreen />, { client });
}
function openClient(client: QueryClient) {
  return renderWithProviders(<ClientCard clientId={ids.client("c1")} />, { client });
}

describe("people list shared between the client card and the matter page", () => {
  it("opens the matter page after a client card without a crash and without asking for the directory", async () => {
    installDemoApi();
    servePage(ownersListed);
    const client = makeTestQueryClient();
    const card = openClient(client);
    // The lead's name on the folder card comes from the card's own answer: the people list is not requested.
    await screen.findByText(new RegExp(leadOfFirstActiveMatter("c1").name));
    card.unmount();
    expect(client.getQueryData(PEOPLE_LIST_KEY)).toBeUndefined();

    openMatter(client);
    expect(await screen.findByRole("heading", { level: 1, name: OPEN.title })).toBeInTheDocument();
    expect(screen.queryByText(/function/)).toBeNull();
    expect(screen.getAllByText(personName(OPEN.lead), { selector: ".mt-wrap" }).length).toBeGreaterThan(0);
  });

  it("keeps the client card complete after a matter page that had to load the directory", async () => {
    installDemoApi();
    // One step owner is not among the matter's people: the matter page asks for the directory.
    let ownerKey = "";
    servePage((page) => {
      const outsider = page.people.find((p) => !p.isLead)!;
      ownerKey = outsider.fullName;
      return mapSteps({ ...page, people: page.people.filter((p) => p.id !== outsider.id) }, (step) => ({
        ...step,
        ownerPersonId: outsider.id,
      }));
    });
    const client = makeTestQueryClient();
    const matter = openMatter(client);
    expect(await screen.findByRole("heading", { level: 1, name: OPEN.title })).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText(ownerKey, { selector: ".mt-wrap" }).length).toBeGreaterThan(0));
    matter.unmount();

    openClient(client);
    expect(await screen.findByText(new RegExp(leadOfFirstActiveMatter("c1").name))).toBeInTheDocument();
  });

  it("ignores a cached value that is not a list and keeps the matter page up", async () => {
    installDemoApi();
    servePage((page) => mapSteps({ ...page, people: page.people.slice(1) }, (step) => ({ ...step, ownerPersonId: page.people[0]!.id })));
    const client = makeTestQueryClient();
    // The old shape: the bare array. Fresh for a minute, so no refetch replaces it before the page renders.
    client.setQueryData(PEOPLE_LIST_KEY, [{ id: "x" }]);
    openMatter(client);
    expect(await screen.findByRole("heading", { level: 1, name: OPEN.title })).toBeInTheDocument();
  });
});

describe("people list cache contract (pin)", () => {
  it("the matter page reader uses the shared key and leaves the raw answer of GET /people in the cache", async () => {
    installDemoApi();
    expect(PEOPLE_LIST_KEY).toEqual(["people", "list"]);
    const client = makeTestQueryClient();
    const { result } = renderHook(() => usePeopleDirectory(true), {
      wrapper: ({ children }) => <TestProviders client={client}>{children}</TestProviders>,
    });
    await waitFor(() => expect(result.current.data?.length).toBeGreaterThan(0));
    const cached = client.getQueryData<{ people: { id: string }[] }>(PEOPLE_LIST_KEY);
    expect(Array.isArray(cached)).toBe(false);
    expect(cached?.people.map((p) => p.id)).toEqual(result.current.data?.map((p) => p.id));
  });
});
