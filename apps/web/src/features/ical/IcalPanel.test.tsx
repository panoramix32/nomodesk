// Builder tests of the iCal panel, rendered on its own (the calendar page that mounts it is another card). The three
// /me/calendar-feed routes are served here, so each test controls answers, delays and failures.
import { PROBLEM_CODES } from "@nomodesk/shared";
import type { QueryClient } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { ME_QUERY_KEY } from "@/lib/me";
import { API, meResponse, problem } from "../../../test/fixtures/demo-api";
import { makeTestQueryClient, renderWithProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";
import { IcalPanel } from "./IcalPanel";
import { CALENDAR_FEED_KEY, feedStatusKey } from "./queries";

const m = messages.ical;
const TOKEN_ONE = "tok-test-not-a-secret-one";
const TOKEN_TWO = "tok-test-not-a-secret-two";
const urlOf = (token: string) => `${API}/ical/${token}/nomodesk.ics`;
const CREATED_AT = "2026-12-14T07:00:00.000Z";

interface FeedApi {
  active: boolean;
  posts: number;
  deletes: number;
  statusReads: number;
  /**
   * Answers for the next writes, in order: a status code to fail with (nothing changes), "ok", "lost" (the write happens
   * and the answer is a 500) or "malformed" (the create happens and its answer carries no URL).
   */
  next: (number | "ok" | "lost" | "malformed")[];
  /** While set, writes wait for it before answering. */
  hold: Promise<void> | null;
}

function serveFeed(initial: Partial<FeedApi> = {}): FeedApi {
  const feed: FeedApi = { active: false, posts: 0, deletes: 0, statusReads: 0, next: [], hold: null, ...initial };
  let issued = 0;
  // Each create gets its own instant on the same day, so a new link can be told from the old one.
  let createdAt = initial.active ? CREATED_AT : null;
  let pending: FeedApi["next"][number] = "ok";
  const failure = (): Response | null => {
    const answer = feed.next.shift() ?? "ok";
    pending = answer;
    if (answer === "ok" || answer === "lost" || answer === "malformed") return null;
    if (answer === 0) return HttpResponse.error();
    if (answer === 429) return problem(429, PROBLEM_CODES.rateLimited);
    return problem(answer, "server.error");
  };
  server.use(
    http.get(`${API}/me/calendar-feed`, () => {
      feed.statusReads += 1;
      return HttpResponse.json({ active: feed.active, createdAt: feed.active ? createdAt : null, lastUsedAt: null });
    }),
    http.post(`${API}/me/calendar-feed`, async () => {
      feed.posts += 1;
      if (feed.hold) await feed.hold;
      const failed = failure();
      if (failed) return failed;
      feed.active = true;
      issued += 1;
      createdAt = issued === 1 ? CREATED_AT : `2026-12-14T0${Math.min(7 + issued, 9)}:00:00.000Z`;
      if (pending === "lost") return problem(500, "server.error");
      if (pending === "malformed") return HttpResponse.json({ url: 42, createdAt }, { status: 201 });
      return HttpResponse.json({ url: urlOf(issued === 1 ? TOKEN_ONE : TOKEN_TWO), createdAt }, { status: 201 });
    }),
    http.delete(`${API}/me/calendar-feed`, async () => {
      feed.deletes += 1;
      if (feed.hold) await feed.hold;
      const failed = failure();
      if (failed) return failed;
      feed.active = false;
      createdAt = null;
      if (pending === "lost") return problem(500, "server.error");
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return feed;
}

function signedIn(personKey = "MT"): QueryClient {
  const client = makeTestQueryClient();
  client.setQueryData(ME_QUERY_KEY, meResponse(personKey));
  return client;
}

const toggle = () => screen.getByRole("button", { name: m.toggle });
const openPanel = async () => userEvent.click(toggle());
const urlField = () => screen.queryByRole("textbox", { name: m.revealed.label });
const pageHolds = (token: string) => document.body.innerHTML.includes(token);
const liveRegion = () => within(screen.getByRole("region", { name: m.toggle })).getByRole("status");
const createButton = () => screen.findByRole("button", { name: m.actions.create });

async function createOnce() {
  await userEvent.click(await createButton());
  await waitFor(() => expect(urlField()).toHaveValue(urlOf(TOKEN_ONE)));
}

function everythingCached(client: QueryClient): string {
  const queries = client
    .getQueryCache()
    .getAll()
    .map((query) => query.state);
  const mutations = client
    .getMutationCache()
    .getAll()
    .map((mutation) => mutation.state);
  return JSON.stringify({ queries, mutations });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("iCal panel: disclosure and status", () => {
  it("is closed at first and reads nothing until opened", async () => {
    const feed = serveFeed();
    renderWithProviders(<IcalPanel />, { client: signedIn() });
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(feed.statusReads).toBe(0);
    await openPanel();
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    expect(await screen.findByText(m.status.none)).toBeInTheDocument();
    expect(await createButton()).toBeInTheDocument();
    expect(screen.getByText(m.warning)).toBeInTheDocument();
    expect(feed.statusReads).toBe(1);
  });

  it("shows the date of an existing feed and never a URL", async () => {
    serveFeed({ active: true });
    renderWithProviders(<IcalPanel />, { client: signedIn() });
    await openPanel();
    expect(await screen.findByText(m.status.active.replace("{date}", "14/12/2026"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: m.actions.regenerate })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: m.actions.revoke })).toBeInTheDocument();
    expect(urlField()).toBeNull();
  });
});

describe("iCal panel: the URL is shown once", () => {
  it("shows the created URL with copy, a webcal link built by replacing the scheme, and keeps it out of cache and storage", async () => {
    const feed = serveFeed();
    const client = signedIn();
    const log = vi.spyOn(console, "log");
    const warn = vi.spyOn(console, "warn");
    const error = vi.spyOn(console, "error");
    renderWithProviders(<IcalPanel />, { client });
    await openPanel();
    await createOnce();

    expect(feed.posts).toBe(1);
    expect(screen.getByRole("button", { name: m.revealed.copy })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: m.revealed.open });
    expect(link).toHaveAttribute("href", `webcal://api.test/ical/${TOKEN_ONE}/nomodesk.ics`);
    expect(screen.getByRole("heading", { name: m.revealed.title })).toHaveFocus();
    expect(await screen.findByText(m.status.active.replace("{date}", "14/12/2026"))).toBeInTheDocument();
    await waitFor(() => expect(liveRegion()).toHaveTextContent(m.announce.created));

    expect(everythingCached(client)).not.toContain(TOKEN_ONE);
    expect(client.getQueryData(feedStatusKey(meResponse("MT").person.id))).toEqual({
      active: true,
      createdAt: CREATED_AT,
      lastUsedAt: null,
    });
    expect(JSON.stringify({ ...localStorage })).not.toContain(TOKEN_ONE);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(TOKEN_ONE);
    expect(window.location.href).not.toContain(TOKEN_ONE);
    const logged = [...log.mock.calls, ...warn.mock.calls, ...error.mock.calls].map((args) =>
      args.map(String).join(" "),
    );
    expect(logged.join("\n")).not.toContain(TOKEN_ONE);
  });

  it("forgets the URL when hidden and moves focus to the status", async () => {
    serveFeed();
    renderWithProviders(<IcalPanel />, { client: signedIn() });
    await openPanel();
    await createOnce();
    await userEvent.click(screen.getByRole("button", { name: m.revealed.hide }));
    expect(urlField()).toBeNull();
    expect(pageHolds(TOKEN_ONE)).toBe(false);
    expect(screen.getByText(m.status.active.replace("{date}", "14/12/2026"))).toHaveFocus();
  });

  it("forgets the URL when the panel is closed, and shows only the status when opened again", async () => {
    serveFeed();
    renderWithProviders(<IcalPanel />, { client: signedIn() });
    await openPanel();
    await createOnce();
    await userEvent.click(toggle());
    expect(pageHolds(TOKEN_ONE)).toBe(false);
    await openPanel();
    expect(await screen.findByText(m.status.active.replace("{date}", "14/12/2026"))).toBeInTheDocument();
    expect(pageHolds(TOKEN_ONE)).toBe(false);
  });

  it("drops the URL as soon as another person is signed in", async () => {
    serveFeed();
    const client = signedIn("MT");
    renderWithProviders(<IcalPanel />, { client });
    await openPanel();
    await createOnce();
    act(() => {
      client.setQueryData(ME_QUERY_KEY, meResponse("NP"));
    });
    expect(pageHolds(TOKEN_ONE)).toBe(false);
    // Signing back in as the first person does not bring it back.
    act(() => {
      client.setQueryData(ME_QUERY_KEY, meResponse("MT"));
    });
    expect(pageHolds(TOKEN_ONE)).toBe(false);
  });

  it("drops the URL when the session goes away", async () => {
    serveFeed();
    const client = signedIn("MT");
    renderWithProviders(<IcalPanel />, { client });
    await openPanel();
    await createOnce();
    act(() => {
      client.removeQueries({ queryKey: ME_QUERY_KEY });
    });
    expect(pageHolds(TOKEN_ONE)).toBe(false);
  });

  it("does not show an answer that arrives after the person changed", async () => {
    let release: () => void = () => {};
    const feed = serveFeed({ hold: new Promise<void>((resolve) => (release = resolve)) });
    const client = signedIn("MT");
    renderWithProviders(<IcalPanel />, { client });
    await openPanel();
    await userEvent.click(await createButton());
    await waitFor(() => expect(feed.posts).toBe(1));
    act(() => {
      client.setQueryData(ME_QUERY_KEY, meResponse("NP"));
    });
    release();
    await waitFor(() => expect(feed.active).toBe(true));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(pageHolds(TOKEN_ONE)).toBe(false);
    expect(everythingCached(client)).not.toContain(TOKEN_ONE);
  });
});

describe("iCal panel: copy", () => {
  it("copies through the Clipboard API inside the click and announces it", async () => {
    serveFeed();
    renderWithProviders(<IcalPanel />, { client: signedIn() });
    await openPanel();
    await createOnce();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    screen.getByRole("button", { name: m.revealed.copy }).click();
    expect(writeText).toHaveBeenCalledWith(urlOf(TOKEN_ONE));
    await waitFor(() => expect(liveRegion()).toHaveTextContent(m.announce.copied));
  });

  it("selects the URL and says so when the clipboard is not available or refuses", async () => {
    serveFeed();
    renderWithProviders(<IcalPanel />, { client: signedIn() });
    await openPanel();
    await createOnce();
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    await userEvent.click(screen.getByRole("button", { name: m.revealed.copy }));
    const field = urlField() as HTMLTextAreaElement;
    expect(field).toHaveFocus();
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(urlOf(TOKEN_ONE).length);
    await waitFor(() => expect(liveRegion()).toHaveTextContent(m.announce.copyFailed));

    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await userEvent.click(screen.getByRole("button", { name: m.revealed.copy }));
    await waitFor(() => expect(liveRegion()).toHaveTextContent(m.announce.copyFailed));
    expect(liveRegion()).not.toHaveTextContent(m.announce.copied);
  });
});

describe("iCal panel: double clicks and failures", () => {
  it("sends one create for a double click", async () => {
    let release: () => void = () => {};
    const feed = serveFeed({ hold: new Promise<void>((resolve) => (release = resolve)) });
    renderWithProviders(<IcalPanel />, { client: signedIn() });
    await openPanel();
    const button = await createButton();
    await userEvent.dblClick(button);
    await userEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute("aria-busy", "true"));
    release();
    await waitFor(() => expect(urlField()).toHaveValue(urlOf(TOKEN_ONE)));
    expect(feed.posts).toBe(1);
  });

  it.each([
    ["a 5xx", 500, m.failed.unknown.create, messages.errors.generic],
    ["no answer", 0, m.failed.unknown.create, messages.errors.codes.network_unreachable],
    ["a 429", 429, m.failed.refused.create, messages.errors.codes.rate_limited],
  ])(
    "keeps a failed create on screen with a retry after %s and never claims success",
    async (_name, status, message, reason) => {
      const feed = serveFeed({ next: [status] });
      renderWithProviders(<IcalPanel />, { client: signedIn() });
      await openPanel();
      await userEvent.click(await createButton());
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(message);
      expect(alert).not.toHaveTextContent(m.failed.unseen);
      expect(alert).toHaveTextContent(reason);
      expect(urlField()).toBeNull();
      expect(liveRegion()).not.toHaveTextContent(m.announce.created);

      await userEvent.click(within(alert).getByRole("button", { name: m.failed.retry }));
      await waitFor(() => expect(urlField()).toHaveValue(urlOf(TOKEN_ONE)));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(feed.posts).toBe(2);
    },
  );
});

describe("iCal panel: new link", () => {
  it("asks first; cancel and Escape send nothing, and focus returns to the button", async () => {
    const feed = serveFeed({ active: true });
    renderWithProviders(<IcalPanel />, { client: signedIn() });
    await openPanel();
    const regenerate = await screen.findByRole("button", { name: m.actions.regenerate });
    await userEvent.click(regenerate);
    let dialog = await screen.findByRole("dialog", { name: m.regenerateDialog.title });
    expect(dialog).toHaveTextContent(m.regenerateDialog.body);
    await userEvent.click(within(dialog).getByRole("button", { name: m.regenerateDialog.cancel }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(regenerate).toHaveFocus();

    await userEvent.click(regenerate);
    dialog = await screen.findByRole("dialog");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(regenerate).toHaveFocus();
    expect(feed.posts).toBe(0);
  });

  it("replaces a URL on screen and says the old link stopped working", async () => {
    const feed = serveFeed();
    renderWithProviders(<IcalPanel />, { client: signedIn() });
    await openPanel();
    await createOnce();
    expect(screen.queryByText(m.revealed.replaced)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: m.actions.regenerate }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: m.regenerateDialog.confirm }));
    await waitFor(() => expect(urlField()).toHaveValue(urlOf(TOKEN_TWO)));
    expect(pageHolds(TOKEN_ONE)).toBe(false);
    expect(screen.getByText(m.revealed.replaced)).toBeInTheDocument();
    expect(feed.posts).toBe(2);
  });

  it("clears the old URL when the new link fails, and offers a retry", async () => {
    serveFeed();
    renderWithProviders(<IcalPanel />, { client: signedIn() });
    await openPanel();
    await createOnce();
    server.use(http.post(`${API}/me/calendar-feed`, () => problem(503, "server.unavailable")));
    await userEvent.click(screen.getByRole("button", { name: m.actions.regenerate }));
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: m.regenerateDialog.confirm }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(m.failed.unknown.regenerate);
    expect(within(alert).getByRole("button", { name: m.failed.retry })).toBeInTheDocument();
    expect(pageHolds(TOKEN_ONE)).toBe(false);
  });
});

describe("iCal panel: revoke", () => {
  it("asks in a dialog that names the subscribed calendars, revokes on confirm and moves focus to create", async () => {
    const feed = serveFeed({ active: true });
    renderWithProviders(<IcalPanel />, { client: signedIn() });
    await openPanel();
    await userEvent.click(await screen.findByRole("button", { name: m.actions.revoke }));
    const dialog = await screen.findByRole("dialog", { name: m.revokeDialog.title });
    expect(dialog).toHaveTextContent(m.revokeDialog.body);
    await userEvent.click(within(dialog).getByRole("button", { name: m.revokeDialog.confirm }));
    expect(await screen.findByText(m.status.none)).toBeInTheDocument();
    expect(feed.deletes).toBe(1);
    expect(await createButton()).toHaveFocus();
    await waitFor(() => expect(liveRegion()).toHaveTextContent(m.announce.revoked));
  });

  it("keeps a failed revoke on screen with a retry, without claiming success", async () => {
    const feed = serveFeed({ active: true, next: [500] });
    renderWithProviders(<IcalPanel />, { client: signedIn() });
    await openPanel();
    await userEvent.click(await screen.findByRole("button", { name: m.actions.revoke }));
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: m.revokeDialog.confirm }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(m.failed.unknown.revoke);
    expect(screen.getByRole("button", { name: m.actions.revoke })).toBeInTheDocument();
    expect(liveRegion()).not.toHaveTextContent(m.announce.revoked);

    await userEvent.click(within(alert).getByRole("button", { name: m.failed.retry }));
    expect(await screen.findByText(m.status.none)).toBeInTheDocument();
    expect(feed.deletes).toBe(2);
    expect(feed.active).toBe(false);
  });
});

describe("iCal panel: the status belongs to one person", () => {
  it("never renders a status read for the person before, after an unmount without sign-out", async () => {
    const feed = serveFeed({ active: true });
    const client = signedIn("MT");
    const first = renderWithProviders(<IcalPanel />, { client });
    await openPanel();
    expect(await screen.findByText(m.status.active.replace("{date}", "14/12/2026"))).toBeInTheDocument();
    // The session ends and the shell unmounts the panel; the query cache is not cleared.
    first.unmount();
    feed.active = false;
    const readsBefore = feed.statusReads;
    client.setQueryData(ME_QUERY_KEY, meResponse("NP"));

    let staleSeen = false;
    const watch = new MutationObserver(() => {
      if (document.body.textContent?.includes(m.status.active.replace("{date}", ""))) staleSeen = true;
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    renderWithProviders(<IcalPanel />, { client });
    await openPanel();
    expect(await screen.findByText(m.status.none)).toBeInTheDocument();
    watch.disconnect();
    expect(staleSeen).toBe(false);
    expect(feed.statusReads - readsBefore).toBe(1);
  });

  it("removes the cached status when the panel closes", async () => {
    serveFeed({ active: true });
    const client = signedIn("MT");
    renderWithProviders(<IcalPanel />, { client });
    await openPanel();
    await screen.findByText(m.status.active.replace("{date}", "14/12/2026"));
    await userEvent.click(toggle());
    const held = client
      .getQueryCache()
      .findAll({ queryKey: CALENDAR_FEED_KEY })
      .filter((query) => query.state.data !== undefined);
    expect(held).toHaveLength(0);
  });
});

describe("iCal panel: unknown outcomes", () => {
  it("after a lost answer to a create that happened, says the link cannot be shown and offers a new one", async () => {
    const feed = serveFeed({ next: ["lost", "ok"] });
    renderWithProviders(<IcalPanel />, { client: signedIn() });
    await openPanel();
    await userEvent.click(await createButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(m.failed.unknown.create);
    expect(alert).not.toHaveTextContent(m.failed.refused.create);
    await waitFor(() => expect(alert).toHaveTextContent(m.failed.unseen));
    expect(within(alert).queryByRole("button", { name: m.failed.retry })).toBeNull();
    expect(urlField()).toBeNull();

    await userEvent.click(within(alert).getByRole("button", { name: m.failed.newLink }));
    const dialog = await screen.findByRole("dialog", { name: m.regenerateDialog.title });
    await userEvent.click(within(dialog).getByRole("button", { name: m.regenerateDialog.confirm }));
    await waitFor(() => expect(urlField()).toHaveValue(urlOf(TOKEN_TWO)));
    expect(screen.getByText(m.revealed.replaced)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(feed.posts).toBe(2);
  });

  it("treats a create answer without a URL as an unknown outcome and renders nothing of it", async () => {
    serveFeed({ next: ["malformed"] });
    renderWithProviders(<IcalPanel />, { client: signedIn() });
    await openPanel();
    await userEvent.click(await createButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(m.failed.unknown.create);
    await waitFor(() => expect(within(alert).getByRole("button", { name: m.failed.newLink })).toBeInTheDocument());
    expect(urlField()).toBeNull();
    expect(screen.queryByRole("link", { name: m.revealed.open })).toBeNull();
  });

  it("stays busy across closing and reopening while a create is in flight, then says the dropped link needs a new one", async () => {
    let release: () => void = () => {};
    const feed = serveFeed({ hold: new Promise<void>((resolve) => (release = resolve)) });
    const client = signedIn();
    renderWithProviders(<IcalPanel />, { client });
    await openPanel();
    await userEvent.click(await createButton());
    await waitFor(() => expect(feed.posts).toBe(1));
    await userEvent.click(toggle());
    await openPanel();
    const button = await createButton();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(liveRegion()).toHaveTextContent(m.busy.create);
    await userEvent.click(button);
    expect(feed.posts).toBe(1);

    release();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(m.failed.dropped);
    expect(within(alert).getByRole("button", { name: m.failed.newLink })).toBeInTheDocument();
    expect(await screen.findByText(m.status.active.replace("{date}", "14/12/2026"))).toBeInTheDocument();
    expect(pageHolds(TOKEN_ONE)).toBe(false);
    expect(everythingCached(client)).not.toContain(TOKEN_ONE);
    expect(feed.posts).toBe(1);
  });
});
