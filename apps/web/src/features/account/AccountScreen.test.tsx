import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { API_URL } from "@/lib/api";
import { renderWithProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";
import { meFixture, meHandler, problemResponse } from "@/features/auth/testing";
import { browser } from "@/features/auth/useSignOut";
import { AccountScreen } from "./AccountScreen";
import { changePasswordErrorOf } from "./ChangePasswordForm";
import { ApiError } from "@nomodesk/api-client";

const pw = messages.account.password;

async function fill(current: string, fresh: string, repeat: string) {
  await userEvent.type(await screen.findByLabelText(pw.current), current);
  await userEvent.type(screen.getByLabelText(pw.new), fresh);
  await userEvent.type(screen.getByLabelText(pw.repeat), `${repeat}{Enter}`);
}

describe("AccountScreen", () => {
  it("shows the person's details as text, not as editable fields", async () => {
    server.use(meHandler());
    renderWithProviders(<AccountScreen />);
    const me = meFixture().person;
    for (const value of [me.fullName, me.email ?? "", me.roleTitle ?? "", me.office ?? ""]) {
      expect(await screen.findByText(value, { selector: "dd" })).toBeInTheDocument();
    }
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("changes the password and announces it", async () => {
    const bodies: unknown[] = [];
    server.use(
      meHandler(),
      http.post(`${API_URL}/auth/change-password`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ token: null, user: {} });
      }),
    );
    renderWithProviders(<AccountScreen />);
    await fill("old-test-password", "New-test-pw1", "New-test-pw1");
    expect(await screen.findByText(pw.changed)).toHaveAttribute("role", "status");
    expect(bodies).toEqual([
      { currentPassword: "old-test-password", newPassword: "New-test-pw1", revokeOtherSessions: true },
    ]);
    expect(screen.getByLabelText(pw.current)).toHaveValue("");
  });

  it("names a wrong current password and focuses it", async () => {
    server.use(
      meHandler(),
      http.post(`${API_URL}/auth/change-password`, () => problemResponse(400, "INVALID_PASSWORD")),
    );
    renderWithProviders(<AccountScreen />);
    await fill("wrong-test-password", "New-test-pw1", "New-test-pw1");
    expect(await screen.findByRole("alert")).toHaveTextContent(pw.errors.wrongCurrent);
    expect(screen.getByLabelText(pw.current)).toHaveFocus();
  });

  it("refuses a short new password before sending", async () => {
    const sent = vi.fn();
    server.use(
      meHandler(),
      http.post(`${API_URL}/auth/change-password`, () => void sent()),
    );
    renderWithProviders(<AccountScreen />);
    await fill("old-test-password", "short", "short");
    expect(screen.getByLabelText(pw.new)).toHaveAttribute("aria-invalid", "true");
    expect(sent).not.toHaveBeenCalled();
  });

  it("signs out from the page", async () => {
    const replace = vi.spyOn(browser, "replace").mockImplementation(() => {});
    server.use(
      meHandler(),
      http.post(`${API_URL}/auth/sign-out`, () => HttpResponse.json({ success: true })),
    );
    renderWithProviders(<AccountScreen />);
    const section = (await screen.findByRole("heading", { name: messages.account.session.title })).closest("section");
    await userEvent.click(
      within(section as HTMLElement).getByRole("button", { name: messages.common.accountMenu.signOut }),
    );
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/signin"));
    replace.mockRestore();
  });
});

describe("my data and the legal pages", () => {
  it("links to the three legal pages", async () => {
    server.use(meHandler());
    renderWithProviders(<AccountScreen />);
    const section = (await screen.findByRole("heading", { name: messages.account.legal.title })).closest("section") as HTMLElement;
    const hrefs = within(section).getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(["/legal/terms", "/legal/privacy", "/legal/cookies"]);
  });

  it("downloads the own data as a JSON file and shows a refusal as text", async () => {
    const clicks: { href: string; download: string }[] = [];
    const created: Blob[] = [];
    Object.assign(URL, {
      createObjectURL: vi.fn((blob: Blob) => {
        created.push(blob);
        return "blob:my-data";
      }),
      revokeObjectURL: vi.fn(),
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push({ href: this.href, download: this.download });
    });
    const person = meFixture().person;
    server.use(
      meHandler(),
      http.get(`${API_URL}/me/export`, () =>
        HttpResponse.json({ exportedAt: "2026-12-14T08:00:00.000Z", person, auditEntries: [] }),
      ),
    );
    renderWithProviders(<AccountScreen />);
    const myData = messages.privacy.myData;
    expect(await screen.findByText(myData.body)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: myData.action }));
    await vi.waitFor(() => expect(clicks).toEqual([{ href: "blob:my-data", download: "nomodesk-my-data-2026-12-14.json" }]));
    expect(JSON.parse(await created[0]!.text()).person.id).toBe(person.id);
    expect(await screen.findByText(myData.started)).toBeInTheDocument();

    server.use(http.get(`${API_URL}/me/export`, () => problemResponse(429, "rate-limited")));
    await userEvent.click(screen.getByRole("button", { name: myData.action }));
    expect(await screen.findByText(messages.errors.codes.rate_limited)).toBeInTheDocument();
    expect(clicks).toHaveLength(1);
    click.mockRestore();
  });
});

describe("changePasswordErrorOf", () => {
  it("maps the API answers to the form's messages", () => {
    const err = (status: number, code: string) => new ApiError({ status, code, requestId: "r" });
    expect(changePasswordErrorOf(err(400, "auth.invalid-password"))).toBe("wrongCurrent");
    expect(changePasswordErrorOf(err(429, "rate-limited"))).toBe("rateLimited");
    expect(changePasswordErrorOf(err(500, "internal"))).toBe("generic");
    expect(changePasswordErrorOf(new Error("x"))).toBe("generic");
  });
});
