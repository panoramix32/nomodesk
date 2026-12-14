import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API_URL } from "@/lib/api";
import { messages } from "@/i18n/messages";
import { renderWithProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";
import { AuthGate, signInUrl } from "./AuthGate";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/today" }));

const me = {
  person: {
    id: "p1",
    fullName: "Test Person",
    initials: "TP",
    email: "t@example.test",
    role: "lawyer",
    isAdmin: false,
  },
  practice: { id: "pr1", name: "Practice" },
  firstLogin: false,
};

describe("AuthGate", () => {
  it("builds the sign-in url with the wanted page in next", () => {
    expect(signInUrl("/matters/m1?tab=steps")).toBe("/signin?next=%2Fmatters%2Fm1%3Ftab%3Dsteps");
  });

  it("renders its children for a signed-in person", async () => {
    server.use(http.get(`${API_URL}/me`, () => HttpResponse.json(me)));
    renderWithProviders(<AuthGate>inside</AuthGate>);
    expect(await screen.findByText("inside")).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("sends an unauthenticated visitor to the sign-in page and shows nothing meanwhile", async () => {
    window.history.pushState({}, "", "/today?x=1");
    server.use(
      http.get(`${API_URL}/me`, () =>
        HttpResponse.json(
          { type: "about:blank", title: "x", status: 401, code: "auth.unauthenticated", requestId: "r1" },
          { status: 401 },
        ),
      ),
    );
    renderWithProviders(<AuthGate>inside</AuthGate>);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/signin?next=%2Ftoday%3Fx%3D1"));
    expect(screen.queryByText("inside")).toBeNull();
  });

  it("shows an error state with retry for any other failure", async () => {
    server.use(
      http.get(`${API_URL}/me`, () =>
        HttpResponse.json(
          { type: "about:blank", title: "x", status: 400, code: "internal", requestId: "r2" },
          { status: 400 },
        ),
      ),
    );
    renderWithProviders(<AuthGate>inside</AuthGate>);
    expect(await screen.findByRole("button", { name: messages.errors.retry })).toBeInTheDocument();
    expect(screen.queryByText("inside")).toBeNull();
    expect(screen.getByRole("main")).toContainElement(screen.getByRole("button", { name: messages.errors.retry }));
  });

  it("shows the loading state inside the main landmark", () => {
    server.use(http.get(`${API_URL}/me`, () => new Promise<never>(() => {})));
    renderWithProviders(<AuthGate>inside</AuthGate>);
    expect(screen.getByRole("main")).toContainElement(screen.getByTestId("skeleton"));
  });
});
