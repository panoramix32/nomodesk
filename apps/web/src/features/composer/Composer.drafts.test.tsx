import { PROBLEM_CODES } from "@nomodesk/shared";
import type { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { EVENTS, MATTERS } from "../../../test/fixtures/demo-data";
import { API, ids, matterPageResponse, newTodayState, problem, todayResponse } from "../../../test/fixtures/demo-api";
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
const fileInput = () => screen.getByLabelText(new RegExp(m.fields.file)) as HTMLInputElement;
const pdf = (name: string) => new File(["%PDF-1.4"], name, { type: "application/pdf" });

/** True when the browser would ask before the page is left (a cancelable beforeunload that something prevented). */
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

/**
 * Answers the create request without an answer. With `commit` the entry is saved first (the request is replayed to the
 * fixture), so the server has it and the browser never hears of it.
 */
function losingTheAnswer(options: { commit: boolean; status?: number }) {
  const state = { lose: true, posts: 0 };
  server.use(
    http.post(`${API}/matters/:matterId/events`, async ({ request }) => {
      if (request.headers.get("x-replayed")) return undefined;
      state.posts += 1;
      if (!state.lose) return undefined;
      if (options.commit) {
        const headers = new Headers(request.headers);
        headers.set("x-replayed", "1");
        headers.delete("content-length");
        await fetch(request.url, { method: "POST", headers, body: await request.text() });
      }
      return options.status ? problem(options.status, PROBLEM_CODES.internal) : HttpResponse.error();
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

describe("a draft of the matter composer", () => {
  usePinnedBrowserClock();

  it("comes back with a notice when the composer is mounted again, files included, and is kept out of browser storage", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    const { rendered, note } = await openMatterComposer(client);
    await userEvent.type(note, NOTE);
    fireEvent.change(fileInput(), { target: { files: [pdf("report.pdf")] } });
    expect(await screen.findByText("report.pdf", { exact: false })).toBeInTheDocument();
    rendered.unmount();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);

    await renderMatter(client);
    expect(await noteField()).toHaveValue(NOTE);
    const notice = screen.getByText(m.draft.restored, { exact: false });
    expect(notice.closest("[role=status]")?.textContent).toContain(m.draft.restoredFiles);
    expect(screen.getByText("report.pdf", { exact: false })).toBeInTheDocument();
    await userEvent.click(
      within(notice.closest("[role=status]") as HTMLElement).getByRole("button", { name: m.draft.dismiss }),
    );
    expect(screen.queryByText(m.draft.restored, { exact: false })).toBeNull();
    expect(screen.getByRole("textbox", { name: m.fields.note })).toHaveValue(NOTE);
  });

  it("is gone after a successful save", async () => {
    const api = installDemoApiW2();
    const client = makeTestQueryClient();
    const { rendered, note } = await openMatterComposer(client);
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    expect(api.count("POST", /\/events$/)).toBe(1);
    rendered.unmount();

    await renderMatter(client);
    expect(await bar()).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull();
  });

  it("is gone after the user discards it, and stays after the question is answered with keep writing", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    const { rendered, note } = await openMatterComposer(client);
    await userEvent.type(note, NOTE);
    await userEvent.click(screen.getByRole("button", { name: m.save.cancel }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: m.discard.keep }));
    rendered.unmount();
    const second = await renderMatter(client);
    expect(await noteField()).toHaveValue(NOTE);

    await userEvent.click(screen.getByRole("button", { name: m.save.cancel }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: m.discard.confirm }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    second.unmount();
    await renderMatter(client);
    expect(await bar()).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull();
  });

  it("is kept when the matter is archived by a later read, with the text visible and nothing to send", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    const { note } = await openMatterComposer(client);
    await userEvent.type(note, NOTE);
    const page = matterPageResponse(matter.id);
    server.use(
      http.get(`${API}/matters/:matterId`, () =>
        HttpResponse.json({ ...page, matter: { ...page.matter, status: "archived" } }),
      ),
    );
    await act(async () => {
      await client.refetchQueries({ queryKey: ["matter", ids.matter(matter.id)] });
    });
    const warning = await screen.findByText(m.draft.archived);
    expect(warning.closest("[role=alert]")).not.toBeNull();
    const text = screen.getByRole("textbox", { name: m.fields.note });
    expect(text).toHaveValue(NOTE);
    expect(text).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: m.save.submit })).toBeNull();
  });
});

describe("the page is left with unsaved work", () => {
  usePinnedBrowserClock();

  it("asks only while the composer holds text", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    const { note } = await openMatterComposer(client);
    expect(leavingIsAsked()).toBe(false);
    await userEvent.type(note, NOTE);
    expect(leavingIsAsked()).toBe(true);
    await userEvent.clear(note);
    expect(leavingIsAsked()).toBe(false);
    await userEvent.type(note, "x");
    expect(leavingIsAsked()).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: m.save.cancel }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: m.discard.confirm }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    expect(leavingIsAsked()).toBe(false);
  });

  it("still asks after the composer is gone from the screen with its text, and again not after a save", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    const { rendered, note } = await openMatterComposer(client);
    await userEvent.type(note, NOTE);
    rendered.unmount();
    expect(leavingIsAsked()).toBe(true);
    await renderMatter(client);
    await userEvent.click(saveButton());
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    expect(leavingIsAsked()).toBe(false);
  });

  it("asks while a file is on its way up and stops asking when the upload is over", async () => {
    installDemoApiW2();
    // The upload is held open by a promise that exists before the request does: releasing it can never be missed,
    // however long the request takes to reach the handler.
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.post(`${API}/events/:eventId/attachments`, async () => {
        await held;
        return undefined;
      }),
    );
    const client = makeTestQueryClient();
    const { note } = await openMatterComposer(client);
    await userEvent.type(note, NOTE);
    fireEvent.change(fileInput(), { target: { files: [pdf("slow.pdf")] } });
    await userEvent.click(saveButton());
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    await waitFor(() => expect(leavingIsAsked()).toBe(true));
    release();
    await waitFor(() => expect(leavingIsAsked()).toBe(false));
  });
});

describe("a failed read of the Today screen while the composer is open", () => {
  usePinnedBrowserClock();

  const { overdue } = todayResponse(newTodayState(), "office");
  const first = overdue[0] as (typeof overdue)[number];
  const openPen = async () =>
    userEvent.click(
      await screen.findByRole("button", { name: (name) => name.includes(first.title) && name.startsWith(m.pen.title) }),
    );

  it("keeps the composer and the text, and says the read failed", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    await renderRouteW2("/today", { client });
    await openPen();
    await userEvent.type(await noteField(), NOTE);
    server.use(http.get(`${API}/today`, () => problem(500, PROBLEM_CODES.internal)));
    await act(async () => {
      await client.refetchQueries({ queryKey: ["today"] });
    });
    await waitFor(() => expect(client.getQueryState(["today", "office"])?.status).toBe("error"));
    expect(screen.getByRole("textbox", { name: m.fields.note })).toHaveValue(NOTE);
    expect(screen.getByText(messages.errors.title)).toBeInTheDocument();
  });

  it("brings the composer back with its text when the Today screen is mounted again", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    const first_ = await renderRouteW2("/today", { client });
    await openPen();
    await userEvent.type(await noteField(), NOTE);
    if (first_.found) first_.unmount();
    await renderRouteW2("/today", { client });
    const restoredNote = await noteField();
    expect(restoredNote).toHaveValue(NOTE);
    expect(screen.getByText(m.draft.restored, { exact: false })).toBeInTheDocument();
    const form = restoredNote.closest("form") as HTMLElement;
    expect(within(form).getByRole("checkbox", { name: new RegExp(first.title) })).toBeChecked();
    expect(leavingIsAsked()).toBe(true);
  });
});

describe("a save whose answer did not arrive", () => {
  usePinnedBrowserClock();

  it("does not send again by itself, reads the timeline, and says the outcome is unknown with the two choices", async () => {
    const api = installDemoApiW2();
    const client = makeTestQueryClient();
    const { note } = await openMatterComposer(client);
    const reads = countTimelineReads();
    const lost = losingTheAnswer({ commit: false });
    await userEvent.type(note, NOTE);
    const before = reads.reads;
    await userEvent.click(saveButton());

    const title = await screen.findByText(m.outcome.title);
    expect(title.closest("[role=alert]")).not.toBeNull();
    expect(screen.queryByText(m.save.failed)).toBeNull();
    expect(screen.queryByText(m.save.failedKept, { exact: false })).toBeNull();
    await waitFor(() => expect(reads.reads).toBeGreaterThan(before));
    expect(await screen.findByText(m.outcome.none)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: m.outcome.exists })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: m.outcome.missing })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: m.fields.note })).toHaveValue(NOTE);
    // The usual save button does not send a second time while the outcome is unknown.
    fireEvent.keyDown(note, { key: "Enter", code: "Enter", ctrlKey: true });
    fireEvent.submit(note.closest("form") as HTMLFormElement);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(lost.posts).toBe(1);
    expect(api.count("POST", /\/events$/)).toBe(0);
  });

  it("saves again only when the user says the entry is not there", async () => {
    const api = installDemoApiW2();
    const client = makeTestQueryClient();
    const { note } = await openMatterComposer(client);
    const lost = losingTheAnswer({ commit: false });
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());
    await screen.findByText(m.outcome.none);

    lost.lose = false;
    await userEvent.click(screen.getByRole("button", { name: m.outcome.missing }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    expect(lost.posts).toBe(2);
    expect(api.count("POST", /\/events$/)).toBe(1);
  });

  it("finds the entry the server did save, defaults to not sending it again, and closes on the user's word", async () => {
    const api = installDemoApiW2();
    const client = makeTestQueryClient();
    const { note } = await openMatterComposer(client);
    const lost = losingTheAnswer({ commit: true });
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());

    expect(await screen.findByText(m.outcome.found)).toBeInTheDocument();
    expect(api.count("POST", /\/events$/)).toBe(1);
    await userEvent.click(screen.getByRole("button", { name: m.outcome.exists }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    expect(lost.posts).toBe(1);
    expect(api.count("POST", /\/events$/)).toBe(1);
    expect(leavingIsAsked()).toBe(false);
    expect(await screen.findByText(NOTE)).toBeInTheDocument();
  });

  it("treats a server error like a lost answer", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    const { note } = await openMatterComposer(client);
    const lost = losingTheAnswer({ commit: false, status: 502 });
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());
    expect(await screen.findByText(m.outcome.title)).toBeInTheDocument();
    expect(lost.posts).toBe(1);
  });

  it("keeps the usual not-saved message and the retry for a refusal", async () => {
    const api = installDemoApiW2();
    const client = makeTestQueryClient();
    const { note } = await openMatterComposer(client);
    let refuse = true;
    server.use(
      http.post(`${API}/matters/:matterId/events`, () => (refuse ? problem(422, PROBLEM_CODES.validation) : undefined)),
    );
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());
    expect(await screen.findByText(m.save.failed)).toBeInTheDocument();
    expect(screen.queryByText(m.outcome.title)).toBeNull();
    refuse = false;
    await userEvent.click(saveButton());
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    expect(api.count("POST", /\/events$/)).toBe(1);
  });
});

describe("the fields while a save is on its way", () => {
  usePinnedBrowserClock();

  it("cannot be changed until the answer comes", async () => {
    installDemoApiW2();
    let release: () => void = () => {};
    server.use(
      http.post(`${API}/matters/:matterId/events`, async () => {
        await new Promise<void>((resolve) => (release = resolve));
        return undefined;
      }),
    );
    const client = makeTestQueryClient();
    const { note } = await openMatterComposer(client);
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());
    await screen.findByRole("button", { name: m.save.saving });

    expect(note).toHaveAttribute("readonly");
    for (const name of [m.fields.from, m.fields.to, m.fields.link, m.fields.nextTitle, m.fields.date]) {
      expect(screen.getByRole("textbox", { name })).toBeDisabled();
    }
    expect(screen.getByRole("combobox", { name: m.fields.kind })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: m.fields.billable })).toBeDisabled();
    expect(fileInput()).toBeDisabled();
    await userEvent.type(note, "more");
    expect(note).toHaveValue(NOTE);
    release();
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
  });
});

describe("an entry being corrected", () => {
  usePinnedBrowserClock();

  const own = EVENTS.find((event) => event.m === matter.id && event.by === "MT")!;
  const entryOf = (text: string) => screen.getByText(text).closest("article") as HTMLElement;
  const editButton = () =>
    within(entryOf(own.note)).getByRole("button", { name: (name) => name.startsWith(m.entry.edit) });

  it("comes back with its changes and the notice when the timeline is mounted again", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    const rendered = await renderMatter(client);
    await screen.findByText(own.note);
    await userEvent.click(editButton());
    await userEvent.type(await noteField(), " and more");
    expect(leavingIsAsked()).toBe(true);
    rendered.unmount();

    await renderMatter(client);
    expect(await noteField()).toHaveValue(`${own.note} and more`);
    expect(screen.getByText(m.draft.restored, { exact: false })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: m.edit.save }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    expect(leavingIsAsked()).toBe(false);
  });

  it("reads the timeline again when the entry is gone or changed under it", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    await renderMatter(client);
    await screen.findByText(own.note);
    const reads = countTimelineReads();
    server.use(http.patch(`${API}/events/:eventId`, () => problem(409, PROBLEM_CODES.matterArchived)));
    await userEvent.click(editButton());
    await userEvent.type(await noteField(), "!");
    const before = reads.reads;
    await userEvent.click(screen.getByRole("button", { name: m.edit.save }));
    await screen.findByText(m.edit.failed);
    await waitFor(() => expect(reads.reads).toBeGreaterThan(before));
  });
});

describe("deleting an entry whose answer was lost", () => {
  usePinnedBrowserClock();

  const own = EVENTS.find((event) => event.m === matter.id && event.by === "MT")!;

  it("counts a not-found answer to the retry as done", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    await renderMatter(client);
    await screen.findByText(own.note);
    let calls = 0;
    server.use(
      http.delete(`${API}/events/:eventId`, () => {
        calls += 1;
        return calls === 1 ? HttpResponse.error() : problem(404, PROBLEM_CODES.notFound);
      }),
    );
    const article = screen.getByText(own.note).closest("article") as HTMLElement;
    await userEvent.click(within(article).getByRole("button", { name: (name) => name.startsWith(m.entry.delete) }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: m.delete.confirm }));
    await within(dialog).findByText(m.delete.failed);

    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: m.delete.confirm }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls).toBe(2);
  });

  it("keeps a not-found answer to the first delete as a failure and reads the timeline again", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    await renderMatter(client);
    await screen.findByText(own.note);
    const reads = countTimelineReads();
    server.use(http.delete(`${API}/events/:eventId`, () => problem(404, PROBLEM_CODES.notFound)));
    const article = screen.getByText(own.note).closest("article") as HTMLElement;
    await userEvent.click(within(article).getByRole("button", { name: (name) => name.startsWith(m.entry.delete) }));
    const dialog = await screen.findByRole("dialog");
    const before = reads.reads;
    await userEvent.click(within(dialog).getByRole("button", { name: m.delete.confirm }));
    await within(dialog).findByText(m.delete.failed);
    await waitFor(() => expect(reads.reads).toBeGreaterThan(before));
  });
});
