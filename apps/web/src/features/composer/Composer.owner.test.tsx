import { PROBLEM_CODES } from "@nomodesk/shared";
import type { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { ME_QUERY_KEY } from "@/lib/me";
import { EVENTS, MATTERS } from "../../../test/fixtures/demo-data";
import {
  API,
  ids,
  meResponse,
  newTodayState,
  problem,
  timelineResponse,
  todayResponse,
} from "../../../test/fixtures/demo-api";
import { installDemoApiW2 } from "../../../test/fixtures/demo-api-w2";
import { renderRouteW2 } from "../../../test/fixtures/route-w2";
import { usePinnedBrowserClock } from "../../../test/fixtures/w2-dom";
import { makeTestQueryClient } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";
import { resetUnloadGuard } from "./unloadGuard";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const m = messages.composer;
const matter = MATTERS.find(
  (candidate) => candidate.status === "active" && EVENTS.some((event) => event.m === candidate.id),
)!;
const MATTER_URL = `/matters/${ids.matter(matter.id)}`;
const NOTE = "Spoke to the other side about the deadline.";

const noteField = () => screen.findByRole("textbox", { name: m.fields.note });
const saveButton = () => screen.getByRole("button", { name: m.save.submit });
const bar = () =>
  screen.findByRole("button", { name: (name) => name.startsWith(m.bar.matter.split(";")[0] as string) });
const pdf = (name: string) => new File(["%PDF-1.4"], name, { type: "application/pdf" });

function leavingIsAsked(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

async function renderMatter(client: QueryClient) {
  const rendered = await renderRouteW2(MATTER_URL, { client });
  if (!rendered.found) throw new Error("the matter page was not found");
  await screen.findByRole("heading", { level: 1, name: matter.title });
  return rendered;
}

async function openMatterComposer(client: QueryClient) {
  const rendered = await renderMatter(client);
  await userEvent.click(await bar());
  return { rendered, note: await noteField() };
}

/** Replays the create to the fixture (when `commit`) and then drops the answer. */
function losingTheAnswer(options: { commit: boolean }) {
  const state = { lose: true, posts: 0, order: [] as string[] };
  server.use(
    http.post(`${API}/matters/:matterId/events`, async ({ request }) => {
      if (request.headers.get("x-replayed")) return undefined;
      state.posts += 1;
      state.order.push("post");
      if (!state.lose) return undefined;
      if (options.commit) {
        const headers = new Headers(request.headers);
        headers.set("x-replayed", "1");
        headers.delete("content-length");
        await fetch(request.url, { method: "POST", headers, body: await request.text() });
      }
      return HttpResponse.error();
    }),
    http.get(`${API}/matters/:matterId/events`, () => {
      state.order.push("get");
      return undefined;
    }),
  );
  return state;
}

function countTimelineReads() {
  const state = { reads: 0 };
  server.use(
    http.get(`${API}/matters/:matterId/events`, () => {
      state.reads += 1;
      return undefined;
    }),
  );
  return state;
}

afterEach(() => resetUnloadGuard());

describe("a draft and the person who wrote it", () => {
  usePinnedBrowserClock();

  it("is not shown to another person who signs in on the same cache, and nothing is kept back", async () => {
    const api = installDemoApiW2();
    const client = makeTestQueryClient();
    await client.prefetchQuery({ queryKey: ME_QUERY_KEY, queryFn: async () => meResponse("MT") });
    const { rendered, note } = await openMatterComposer(client);
    await userEvent.type(note, NOTE);
    rendered.unmount();
    expect(leavingIsAsked()).toBe(true);

    api.setUser("NP");
    client.setQueryData(ME_QUERY_KEY, meResponse("NP"));
    expect(leavingIsAsked()).toBe(false);
    await renderMatter(client);
    expect(await bar()).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull();
  });

  it("is not offered on Today to another person either", async () => {
    const api = installDemoApiW2();
    const client = makeTestQueryClient();
    await client.prefetchQuery({ queryKey: ME_QUERY_KEY, queryFn: async () => meResponse("MT") });
    const { overdue } = todayResponse(newTodayState(), "office");
    const first = overdue[0] as (typeof overdue)[number];
    const shown = await renderRouteW2("/today", { client });
    await userEvent.click(
      await screen.findByRole("button", { name: (name) => name.includes(first.title) && name.startsWith(m.pen.title) }),
    );
    await userEvent.type(await noteField(), NOTE);
    if (shown.found) shown.unmount();

    api.setUser("NP");
    client.setQueryData(ME_QUERY_KEY, meResponse("NP"));
    await renderRouteW2("/today", { client });
    await screen.findByRole("button", { name: (name) => name.startsWith(m.bar.today.split(";")[0] as string) });
    expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull();
    expect(leavingIsAsked()).toBe(false);
  });

  it("is dropped when the signed-in person becomes unknown", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    await client.prefetchQuery({ queryKey: ME_QUERY_KEY, queryFn: async () => meResponse("MT") });
    const { rendered, note } = await openMatterComposer(client);
    await userEvent.type(note, NOTE);
    rendered.unmount();
    expect(leavingIsAsked()).toBe(true);
    client.removeQueries({ queryKey: ME_QUERY_KEY });
    expect(leavingIsAsked()).toBe(false);
  });
});

describe("a save whose outcome is unknown, when the form is left and opened again", () => {
  usePinnedBrowserClock();

  it("shows the unknown-outcome alert again and no save button", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    const { rendered, note } = await openMatterComposer(client);
    losingTheAnswer({ commit: false });
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());
    await screen.findByText(m.outcome.none);
    rendered.unmount();

    await renderMatter(client);
    expect(await screen.findByText(m.outcome.title)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: m.fields.note })).toHaveValue(NOTE);
    expect(screen.queryByRole("button", { name: m.save.submit })).toBeNull();
    expect(await screen.findByRole("button", { name: m.outcome.missing })).toBeInTheDocument();
  });
});

describe("the entry that was found after a lost answer", () => {
  usePinnedBrowserClock();

  it("is shown with its date, author and text, and the files are said to go onto it", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    const { note } = await openMatterComposer(client);
    losingTheAnswer({ commit: true });
    await userEvent.type(note, NOTE);
    fireEvent.change(screen.getByLabelText(new RegExp(m.fields.file)), { target: { files: [pdf("report.pdf")] } });
    await userEvent.click(saveButton());

    const found = await screen.findByText(m.outcome.found);
    const alert = found.closest("[role=alert]") as HTMLElement;
    expect(alert.textContent).toContain(NOTE);
    expect(alert.textContent).toContain(meResponse("MT").person.fullName);
    expect(alert.textContent).toContain("14/12/2026");
    expect(alert.textContent).toContain(m.outcome.foundFiles);
  });

  it("is looked for by ids, from a list read before the create when the timeline was not loaded", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    const { overdue } = todayResponse(newTodayState(), "office");
    const first = overdue[0] as (typeof overdue)[number];
    await renderRouteW2("/today", { client });
    await userEvent.click(
      await screen.findByRole("button", { name: (name) => name.includes(first.title) && name.startsWith(m.pen.title) }),
    );
    const note = await noteField();
    const lost = losingTheAnswer({ commit: true });
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());

    expect(await screen.findByText(m.outcome.found)).toBeInTheDocument();
    expect(lost.order.indexOf("get")).toBeGreaterThanOrEqual(0);
    expect(lost.order.indexOf("get")).toBeLessThan(lost.order.indexOf("post"));
  });
});

describe("an unknown outcome with no entry found", () => {
  usePinnedBrowserClock();

  it("offers a new check before the save is repeated", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    const { note } = await openMatterComposer(client);
    losingTheAnswer({ commit: false });
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());
    await screen.findByText(m.outcome.none);

    const recheck = screen.getByRole("button", { name: m.outcome.recheck });
    const missing = screen.getByRole("button", { name: m.outcome.missing });
    expect(recheck.compareDocumentPosition(missing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const reads = countTimelineReads();
    await userEvent.click(recheck);
    await waitFor(() => expect(reads.reads).toBeGreaterThan(0));
    expect(await screen.findByText(m.outcome.none)).toBeInTheDocument();
  });
});

describe("an edit draft whose entry is gone", () => {
  usePinnedBrowserClock();

  const own = EVENTS.find((event) => event.m === matter.id && event.by === "MT")!;
  const editButton = () => {
    const article = screen.getByText(own.note).closest("article") as HTMLElement;
    return within(article).getByRole("button", { name: (name) => name.startsWith(m.entry.edit) });
  };

  it("is dropped with a line when the save finds no entry", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    const rendered = await renderMatter(client);
    await screen.findByText(own.note);
    server.use(http.patch(`${API}/events/:eventId`, () => problem(404, PROBLEM_CODES.notFound)));
    await userEvent.click(editButton());
    await userEvent.type(await noteField(), "!");
    await userEvent.click(screen.getByRole("button", { name: m.edit.save }));
    expect(await screen.findByText(m.edit.gone)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull();
    expect(leavingIsAsked()).toBe(false);
    rendered.unmount();
  });

  it("is dropped with a line when the timeline no longer has the entry", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    const rendered = await renderMatter(client);
    await screen.findByText(own.note);
    await userEvent.click(editButton());
    await userEvent.type(await noteField(), "!");
    rendered.unmount();
    expect(leavingIsAsked()).toBe(true);

    const page = timelineResponse(matter.id);
    server.use(
      http.get(`${API}/matters/:matterId/events`, () =>
        HttpResponse.json({ ...page, events: page.events.filter((event) => event.note !== own.note) }),
      ),
    );
    await renderMatter(client);
    expect(await screen.findByText(m.edit.gone)).toBeInTheDocument();
    expect(leavingIsAsked()).toBe(false);
  });
});

describe("the Today screen after a failed read", () => {
  usePinnedBrowserClock();

  const { overdue } = todayResponse(newTodayState(), "office");
  const first = overdue[0] as (typeof overdue)[number];

  it("says the list may be out of date", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    await renderRouteW2("/today", { client });
    await screen.findByText(first.title, { exact: false });
    server.use(http.get(`${API}/today`, () => problem(500, PROBLEM_CODES.internal)));
    await act(async () => {
      await client.refetchQueries({ queryKey: ["today"] });
    });
    expect(await screen.findByText(m.todayStale)).toBeInTheDocument();
  });

  it("does not show the rows of the other scope under the toggle of the new one", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    await renderRouteW2("/today", { client });
    await screen.findByText(first.title, { exact: false });
    server.use(
      http.get(`${API}/today`, ({ request }) =>
        new URL(request.url).searchParams.get("scope") === "me" ? problem(500, PROBLEM_CODES.internal) : undefined,
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: messages.today.scope.me }));
    await screen.findByText(m.todayStale);
    expect(screen.queryByText(first.title, { exact: false })).toBeNull();
    expect(screen.getByRole("button", { name: messages.today.scope.office })).toBeInTheDocument();
  });
});
