import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { configHandler, meHandler } from "@/features/auth/testing";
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
});
