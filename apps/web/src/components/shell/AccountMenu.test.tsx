import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { API_URL } from "@/lib/api";
import { configHandler, meFixture, meHandler, problemResponse } from "@/features/auth/testing";
import { browser } from "@/features/auth/useSignOut";
import { renderWithProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";
import { AccountMenu } from "./AccountMenu";
import { DemoNotice } from "./DemoNotice";
import { MobileMenu } from "./MobileMenu";

vi.mock("next/navigation", () => ({ usePathname: () => "/today" }));

const menu = messages.common.accountMenu;
const triggerName = new RegExp(meFixture().person.fullName);

afterEach(() => vi.restoreAllMocks());

describe("AccountMenu", () => {
  it("opens from the person's initials and closes on Escape with focus back on the trigger", async () => {
    server.use(meHandler());
    renderWithProviders(<AccountMenu />);
    const trigger = await screen.findByRole("button", { name: triggerName });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: menu.myAccount })).toBeNull();

    await userEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: menu.myAccount })).toHaveAttribute("href", "/account");
    expect(screen.getByRole("button", { name: menu.signOut })).toBeVisible();

    await userEvent.keyboard("{Escape}");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
  });

  it("closes on a click outside", async () => {
    server.use(meHandler());
    renderWithProviders(
      <>
        <p>outside</p>
        <AccountMenu />
      </>,
    );
    const trigger = await screen.findByRole("button", { name: triggerName });
    await userEvent.click(trigger);
    await userEvent.click(screen.getByText("outside"));
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("signs out, forgets the cache and loads the sign-in page", async () => {
    const replace = vi.spyOn(browser, "replace").mockImplementation(() => {});
    const signOut = vi.fn();
    server.use(
      meHandler(),
      http.post(`${API_URL}/auth/sign-out`, () => {
        signOut();
        return HttpResponse.json({ success: true });
      }),
    );
    renderWithProviders(<AccountMenu />);
    await userEvent.click(await screen.findByRole("button", { name: triggerName }));
    await userEvent.click(screen.getByRole("button", { name: menu.signOut }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/signin"));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("stays on the page and says so when signing out fails", async () => {
    const replace = vi.spyOn(browser, "replace").mockImplementation(() => {});
    server.use(
      meHandler(),
      http.post(`${API_URL}/auth/sign-out`, () => problemResponse(500, "internal")),
    );
    renderWithProviders(<AccountMenu />);
    await userEvent.click(await screen.findByRole("button", { name: triggerName }));
    await userEvent.click(screen.getByRole("button", { name: menu.signOut }));
    expect(await screen.findByText(menu.signOutFailed)).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("MobileMenu", () => {
  it("lists my account and sign out for the narrow-screen menu", async () => {
    server.use(meHandler());
    renderWithProviders(<MobileMenu />);
    expect(await screen.findByRole("link", { name: menu.myAccount })).toHaveAttribute("href", "/account");
    expect(screen.getByRole("button", { name: menu.signOut })).toBeInTheDocument();
  });
});

describe("DemoNotice", () => {
  it("shows the notice only when GET /config reports demoMode", async () => {
    server.use(configHandler({ demoMode: true }));
    const first = renderWithProviders(<DemoNotice />);
    expect(await screen.findByText(messages.common.demo.notice)).toBeInTheDocument();
    first.unmount();

    let answered = false;
    server.use(
      http.get(`${API_URL}/config`, () => {
        answered = true;
        return HttpResponse.json({ demoMode: false, mailEnabled: true, version: "test" });
      }),
    );
    renderWithProviders(<DemoNotice />);
    await waitFor(() => expect(answered).toBe(true));
    expect(screen.queryByText(messages.common.demo.notice)).toBeNull();
  });
});
