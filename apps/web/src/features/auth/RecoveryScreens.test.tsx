import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { API_URL } from "@/lib/api";
import { renderWithProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";
import { ForgotPasswordScreen } from "./ForgotPasswordScreen";
import { ResetPasswordScreen } from "./ResetPasswordScreen";
import { configHandler, problemResponse } from "./testing";

const nav = vi.hoisted(() => ({ search: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => nav.search }));

const forgot = messages.auth.forgot;
const reset = messages.auth.reset;

describe("ForgotPasswordScreen", () => {
  it("with mail enabled sends the reset request with the reset page as redirect and gives the same answer", async () => {
    const bodies: unknown[] = [];
    server.use(
      configHandler({ mailEnabled: true }),
      http.post(`${API_URL}/auth/request-password-reset`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ status: true });
      }),
    );
    renderWithProviders(<ForgotPasswordScreen />);
    await userEvent.type(await screen.findByLabelText(forgot.email), "someone@office.example{Enter}");
    expect(await screen.findByText(forgot.sent)).toHaveAttribute("role", "status");
    expect(bodies).toEqual([
      { email: "someone@office.example", redirectTo: `${window.location.origin}/reset-password` },
    ]);
  });

  it("asks for an email before sending anything", async () => {
    server.use(configHandler({ mailEnabled: true }));
    renderWithProviders(<ForgotPasswordScreen />);
    await userEvent.click(await screen.findByRole("button", { name: forgot.submit }));
    expect(screen.getByLabelText(forgot.email)).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText(forgot.email)).toHaveFocus();
  });
});

describe("ResetPasswordScreen", () => {
  beforeEach(() => {
    nav.search = new URLSearchParams();
  });

  it("without a token offers a new link instead of a form", () => {
    renderWithProviders(<ResetPasswordScreen />);
    expect(screen.getByText(reset.missingToken)).toBeInTheDocument();
    expect(screen.queryByLabelText(reset.newPassword)).toBeNull();
    expect(screen.getByRole("link", { name: reset.requestNew })).toHaveAttribute("href", "/forgot-password");
  });

  it("checks both entries, then saves the new password with the token", async () => {
    nav.search = new URLSearchParams("token=tok-test");
    const bodies: unknown[] = [];
    server.use(
      http.post(`${API_URL}/auth/reset-password`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ status: true });
      }),
    );
    renderWithProviders(<ResetPasswordScreen />);
    const fresh = screen.getByLabelText(reset.newPassword);
    const repeat = screen.getByLabelText(reset.repeat);
    expect(fresh).toHaveAttribute("autocomplete", "new-password");

    await userEvent.type(fresh, "twelve-chars");
    await userEvent.type(repeat, "twelve-charz{Enter}");
    expect(repeat).toHaveAttribute("aria-invalid", "true");
    expect(bodies).toEqual([]);

    await userEvent.clear(repeat);
    await userEvent.type(repeat, "twelve-chars{Enter}");
    expect(await screen.findByText(reset.done)).toHaveAttribute("role", "status");
    expect(bodies).toEqual([{ token: "tok-test", newPassword: "twelve-chars" }]);
  });

  it("says when the link has expired", async () => {
    nav.search = new URLSearchParams("token=old-test");
    server.use(http.post(`${API_URL}/auth/reset-password`, () => problemResponse(400, "INVALID_TOKEN")));
    renderWithProviders(<ResetPasswordScreen />);
    await userEvent.type(screen.getByLabelText(reset.newPassword), "twelve-chars");
    await userEvent.type(screen.getByLabelText(reset.repeat), "twelve-chars{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(reset.invalidToken);
  });
});
