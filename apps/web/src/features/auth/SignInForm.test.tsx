import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { API_URL } from "@/lib/api";
import { renderWithProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";
import { SignInForm } from "./SignInForm";
import { meFixture, meHandler, problemResponse } from "./testing";

const nav = vi.hoisted(() => ({ search: new URLSearchParams(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: nav.replace }),
  useSearchParams: () => nav.search,
}));

const t = messages.auth.signIn;

async function submit(email: string, password: string) {
  await userEvent.type(screen.getByLabelText(t.email), email);
  await userEvent.type(screen.getByLabelText(t.password), `${password}{Enter}`);
}

describe("SignInForm", () => {
  beforeEach(() => {
    nav.search = new URLSearchParams();
    nav.replace.mockReset();
  });

  it("is empty on load and sets the autocomplete hints for password managers", () => {
    renderWithProviders(<SignInForm />);
    expect(screen.getByLabelText(t.email)).toHaveValue("");
    expect(screen.getByLabelText(t.email)).toHaveAttribute("autocomplete", "username");
    expect(screen.getByLabelText(t.password)).toHaveValue("");
    expect(screen.getByLabelText(t.password)).toHaveAttribute("autocomplete", "current-password");
  });

  it("refuses an address that is not an email without sending anything", async () => {
    const sent = vi.fn();
    server.use(http.post(`${API_URL}/auth/sign-in/email`, () => void sent()));
    renderWithProviders(<SignInForm />);
    await submit("not-an-email", "some-test-password");
    expect(screen.getByText(t.errors.emailInvalid)).toBeInTheDocument();
    expect(screen.getByLabelText(t.email)).toHaveFocus();
    expect(sent).not.toHaveBeenCalled();
  });

  it("goes to the ready screen on the first login, ignoring next", async () => {
    nav.search = new URLSearchParams("next=/matters/abc");
    server.use(
      http.post(`${API_URL}/auth/sign-in/email`, () => HttpResponse.json({ redirect: false, token: "t", user: {} })),
      meHandler(meFixture({ firstLogin: true })),
    );
    renderWithProviders(<SignInForm />);
    await submit("test.person@office.example", "some-test-password");
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/ready"));
  });

  it("follows a same-origin next on a later login", async () => {
    nav.search = new URLSearchParams("next=/matters/abc");
    server.use(
      http.post(`${API_URL}/auth/sign-in/email`, () => HttpResponse.json({ redirect: false, token: "t", user: {} })),
      meHandler(),
    );
    renderWithProviders(<SignInForm />);
    await submit("test.person@office.example", "some-test-password");
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/matters/abc"));
  });

  it("ignores a next that points at another origin", async () => {
    nav.search = new URLSearchParams("next=//evil.example/x");
    server.use(
      http.post(`${API_URL}/auth/sign-in/email`, () => HttpResponse.json({ redirect: false, token: "t", user: {} })),
      meHandler(),
    );
    renderWithProviders(<SignInForm />);
    await submit("test.person@office.example", "some-test-password");
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/today"));
  });

  it("explains a rate limit and keeps the visitor on the page", async () => {
    server.use(http.post(`${API_URL}/auth/sign-in/email`, () => problemResponse(429, "rate-limited")));
    renderWithProviders(<SignInForm />);
    await submit("test.person@office.example", "some-test-password");
    expect(await screen.findByRole("alert")).toHaveTextContent(t.errors.rateLimited);
    expect(nav.replace).not.toHaveBeenCalled();
  });
});
