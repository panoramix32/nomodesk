import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { API_URL } from "@/lib/api";
import { renderWithProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";
import { ReadyScreen } from "./ReadyScreen";
import { meFixture, meHandler } from "./testing";

const names = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => `${prefix} ${index + 1}`);

const summary = {
  practice: meFixture().practice,
  counts: { categories: 13, templates: 9, matters: 18, clients: 11, activeMatters: 13, archivedMatters: 5 },
  categoryNames: names("Category", 13),
  templateNames: names("Template", 9),
};

const countsList = () => screen.findByRole("list", { name: messages.auth.ready.countsLabel });

function installApi(firstLogin: boolean) {
  const seen = vi.fn();
  server.use(
    meHandler(meFixture({ firstLogin })),
    http.get(`${API_URL}/practice/summary`, () => HttpResponse.json(summary)),
    http.post(`${API_URL}/me/ready-seen`, () => {
      seen();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return seen;
}

describe("ReadyScreen", () => {
  it("shows the counts of the practice and links to the Today screen", async () => {
    installApi(true);
    renderWithProviders(<ReadyScreen />);
    expect(screen.getByRole("heading", { level: 1, name: messages.auth.ready.title })).toBeInTheDocument();
    const list = await countsList();
    expect(list).toHaveTextContent(/13\s*\S+/);
    expect(list).toHaveTextContent(/18\s*\S+.*11/);
    expect(screen.getByRole("link", { name: messages.auth.ready.open })).toHaveAttribute("href", "/today");
  });

  it("names the first seven categories and six templates with the rest counted, and splits the matters into active and archived", async () => {
    installApi(true);
    renderWithProviders(<ReadyScreen />);
    const [categories, templates, matters] = within(await countsList()).getAllByRole("listitem", { hidden: false }).filter((item) => item.classList.contains("ready-panel"));
    const shownIn = (panel: HTMLElement) => within(panel).getAllByRole("listitem").map((item) => item.textContent);
    expect(shownIn(categories!)).toEqual([...names("Category", 7).map((name) => `§ ${name}`), "\u03BA\u03B1\u03B9 6 \u03B1\u03BA\u03CC\u03BC\u03B7"]);
    expect(shownIn(templates!)).toEqual([...names("Template", 6), "\u03BA\u03B1\u03B9 3 \u03B1\u03BA\u03CC\u03BC\u03B7"]);
    expect(shownIn(matters!)).toEqual(["13 \u03B5\u03BD\u03B5\u03C1\u03B3\u03BF\u03AF", "5 \u03B1\u03C1\u03C7\u03B5\u03B9\u03BF\u03B8\u03B5\u03C4\u03B7\u03BC\u03AD\u03BD\u03BF\u03B9"]);
  });

  it("writes no remainder line when every name is shown", async () => {
    installApi(true);
    server.use(
      http.get(`${API_URL}/practice/summary`, () =>
        HttpResponse.json({ ...summary, counts: { ...summary.counts, categories: 2, templates: 1 }, categoryNames: names("Category", 2), templateNames: names("Template", 1) }),
      ),
    );
    renderWithProviders(<ReadyScreen />);
    const panels = within(await countsList()).getAllByRole("listitem").filter((item) => item.classList.contains("ready-panel"));
    expect(within(panels[0]!).getAllByRole("listitem")).toHaveLength(2);
    expect(within(panels[1]!).getAllByRole("listitem")).toHaveLength(1);
  });

  it("marks the screen seen once on the first login", async () => {
    const seen = installApi(true);
    renderWithProviders(<ReadyScreen />);
    await waitFor(() => expect(seen).toHaveBeenCalledTimes(1));
    await countsList();
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("does not mark it again for a person who has seen it", async () => {
    const seen = installApi(false);
    renderWithProviders(<ReadyScreen />);
    await countsList();
    expect(seen).not.toHaveBeenCalled();
  });

  it("keeps the way to the Today screen when recording the visit fails", async () => {
    installApi(true);
    const failed = vi.fn();
    server.use(
      http.post(`${API_URL}/me/ready-seen`, () => {
        failed();
        return HttpResponse.json(
          { type: "about:blank", title: "x", status: 500, code: "internal", requestId: "r" },
          { status: 500 },
        );
      }),
    );
    renderWithProviders(<ReadyScreen />);
    await waitFor(() => expect(failed).toHaveBeenCalledTimes(1));
    expect(await countsList()).toBeInTheDocument();
    expect(screen.getByRole("link", { name: messages.auth.ready.open })).toHaveAttribute("href", "/today");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
