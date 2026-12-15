import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { configHandler, meFixture, meHandler, problemResponse } from "@/features/auth/testing";
import { API_URL } from "@/lib/api";
import { messages } from "@/i18n/messages";
import { renderWithProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";
import { AppShell } from "./AppShell";

const navigation = vi.hoisted(() => ({ pathname: "/register/x" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname }));

const ALL = ["today", "register", "calendar", "finance", "settings"] as const;

describe("AppShell", () => {
  beforeEach(() => {
    server.use(meHandler(), configHandler());
  });

  it("lists the enabled destinations in the design's order and marks the current one", () => {
    navigation.pathname = "/register/x";
    renderWithProviders(<AppShell enabled={[...ALL].reverse()}>content</AppShell>);
    const nav = screen.getByRole("navigation", { name: messages.common.nav.label });
    const labels = within(nav)
      .getAllByRole("link")
      .map((link) => link.textContent);
    expect(labels).toEqual([
      messages.common.nav.today,
      messages.common.nav.register,
      messages.common.nav.calendar,
      messages.common.nav.finance,
      messages.common.nav.settings,
    ]);
    expect(within(nav).getByRole("link", { name: messages.common.nav.register })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: messages.common.nav.today })).not.toHaveAttribute("aria-current");
  });

  it("shows only what is enabled, and no navigation or menu button when nothing is", () => {
    renderWithProviders(<AppShell enabled={[]}>content</AppShell>);
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByRole("button", { name: messages.common.nav.menu })).toBeNull();
    expect(screen.getByRole("main")).toHaveTextContent("content");
  });

  it("renders main as the focusable skip target", () => {
    renderWithProviders(<AppShell enabled={[]}>content</AppShell>);
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("id", "main");
    expect(main).toHaveAttribute("tabindex", "-1");
  });

  it("opens and closes the menu with aria-expanded", async () => {
    navigation.pathname = "/today";
    renderWithProviders(<AppShell enabled={["today"]}>content</AppShell>);
    const button = screen.getByRole("button", { name: messages.common.nav.menu });
    expect(button).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(button.getAttribute("aria-controls") ?? "")).toHaveAttribute("data-open", "true");
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  describe("practice name beside the mark", () => {
    const markLink = () => screen.getByRole("link", { name: new RegExp(`^${messages.common.appName}`) });
    const aloneRe = new RegExp(`^${messages.common.appName}$`);

    it("puts the name from GET /me inside the link to the Today screen, in one line that the stylesheet cuts", async () => {
      navigation.pathname = "/today";
      renderWithProviders(<AppShell enabled={[]}>content</AppShell>);
      const name = meFixture().practice.name;
      await waitFor(() => expect(markLink()).toHaveTextContent(name));
      expect(markLink()).toHaveAttribute("href", "/today");
      expect(within(markLink()).getByText(name)).toHaveClass("mark-office");
    });

    it("gives the name its full text as a title, also when it is short, and no title while the name is not known", async () => {
      navigation.pathname = "/today";
      const name = meFixture().practice.name;
      const loaded = renderWithProviders(<AppShell enabled={[]}>content</AppShell>);
      await waitFor(() => expect(markLink()).toHaveTextContent(name));
      expect(within(markLink()).getByText(name)).toHaveAttribute("title", name);
      loaded.unmount();

      server.use(http.get(`${API_URL}/me`, () => new Promise<never>(() => {})));
      renderWithProviders(<AppShell enabled={[]}>content</AppShell>);
      expect(markLink().querySelector("[title]")).toBeNull();
    });

    it("lets the mark stand alone while GET /me is pending and when it failed, and asks for nothing else", async () => {
      navigation.pathname = "/today";
      const requested: string[] = [];
      server.use(
        configHandler(),
        http.get(`${API_URL}/me`, () => new Promise<never>(() => {})),
        http.get(`${API_URL}/practice/summary`, () => {
          requested.push("summary");
          return HttpResponse.json({});
        }),
      );
      const pending = renderWithProviders(<AppShell enabled={[]}>content</AppShell>);
      expect(markLink()).toHaveTextContent(aloneRe);
      pending.unmount();

      server.use(http.get(`${API_URL}/me`, () => problemResponse(500, "internal")));
      renderWithProviders(<AppShell enabled={[]}>content</AppShell>);
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(markLink()).toHaveTextContent(aloneRe);
      expect(requested).toEqual([]);
    });
  });
});
