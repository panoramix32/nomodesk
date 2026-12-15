import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { API_URL } from "@/lib/api";
import { renderWithProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";
import { LEGAL_PAGES } from "./content";
import { LegalPage } from "./LegalPage";
import { PublicFooter } from "./PublicFooter";

vi.mock("next/navigation", () => ({ usePathname: () => "/legal/privacy" }));

const legal = messages.legal;

function configAnswers(version: string) {
  server.use(http.get(`${API_URL}/config`, () => HttpResponse.json({ demoMode: false, mailEnabled: false, version })));
}

describe("the legal pages", () => {
  it.each(LEGAL_PAGES)("%s has one h1, the draft notice and the date, and its h2 follow the catalogue", async (page) => {
    configAnswers("9.9.9");
    renderWithProviders(<LegalPage page={page} />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(legal[page].title);
    expect(screen.getByText(legal.draft.text)).toBeTruthy();
    const h2 = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
    const expected = legal[page].sections.map((section) => section.heading);
    if (page === "cookies") expected.push(legal.cookies.table.heading);
    expect(h2).toEqual(expected);
    await screen.findByText(legal.info.version.replace("{version}", "9.9.9"));
  });

  it("shows the office's details as the bracketed placeholders and no raw template token", () => {
    configAnswers("1.0.0");
    const { container } = renderWithProviders(<LegalPage page="privacy" />);
    const text = container.textContent ?? "";
    expect(text).toContain(legal.placeholder.office);
    expect(text).toContain(legal.placeholder.host);
    expect(text).not.toMatch(/\{\w+\}/);
  });

  it("stays readable without the version line when GET /config fails", async () => {
    let asked = false;
    server.use(
      http.get(`${API_URL}/config`, () => {
        asked = true;
        return new HttpResponse(null, { status: 500 });
      }),
    );
    renderWithProviders(<LegalPage page="cookies" />);
    await waitFor(() => expect(asked).toBe(true));
    expect(screen.queryByText(/9\.9\.9/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(legal.cookies.title);
  });

  it("lists the one session cookie with its name, purpose, lifetime and attributes", () => {
    configAnswers("1.0.0");
    renderWithProviders(<LegalPage page="cookies" />);
    const terms = screen.getAllByRole("term").map((term) => term.textContent);
    expect(terms).toEqual([legal.cookies.table.name, legal.cookies.table.purpose, legal.cookies.table.lifetime, legal.cookies.table.attributes]);
    expect(screen.getByText(legal.cookies.table.nameValue)).toBeTruthy();
  });
});

describe("the footer of the public pages", () => {
  it("links the three legal pages by name and marks the current one", () => {
    renderWithProviders(<PublicFooter />);
    const nav = screen.getByRole("navigation", { name: legal.footer.label });
    const links = within(nav).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/legal/terms", "/legal/privacy", "/legal/cookies"]);
    expect(links.map((link) => link.textContent)).toEqual([legal.footer.terms, legal.footer.privacy, legal.footer.cookies]);
    expect(within(nav).getByRole("link", { current: "page" }).textContent).toBe(legal.footer.privacy);
  });
});
