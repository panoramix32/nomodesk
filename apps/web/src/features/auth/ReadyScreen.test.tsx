import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { API_URL } from "@/lib/api";
import { renderWithProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";
import { ReadyScreen } from "./ReadyScreen";
import { meFixture, meHandler } from "./testing";

const summary = {
  practice: meFixture().practice,
  counts: { categories: 13, templates: 9, matters: 18, clients: 11 },
};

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
    const list = await screen.findByRole("list");
    expect(list).toHaveTextContent(/13\s*\S+/);
    expect(list).toHaveTextContent(/18\s*\S+.*11/);
    expect(screen.getByRole("link", { name: messages.auth.ready.open })).toHaveAttribute("href", "/today");
  });

  it("marks the screen seen once on the first login", async () => {
    const seen = installApi(true);
    renderWithProviders(<ReadyScreen />);
    await waitFor(() => expect(seen).toHaveBeenCalledTimes(1));
    await screen.findByRole("list");
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("does not mark it again for a person who has seen it", async () => {
    const seen = installApi(false);
    renderWithProviders(<ReadyScreen />);
    await screen.findByRole("list");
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
    expect(await screen.findByRole("list")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: messages.auth.ready.open })).toHaveAttribute("href", "/today");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
