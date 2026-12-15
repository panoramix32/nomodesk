// Wave 3 acceptance, the shell: the five navigation items all enabled, and the practice name in the header with its full text.
// Component level: pages are rendered by their route path inside the signed-in layout with the demo seed and the routes of
// waves 1 to 3 served by MSW (fixtures/demo-api-w3-office.ts). Widths are carried by the table below as labels only: jsdom has
// no layout, and the truncation itself is a style the e2e sweep looks at.
//
// Vocabulary the shell must offer:
//   navigation named "Κύρια πλοήγηση" with the links "Σήμερα" (/today), "Φάκελοι" (/register), "Ημερολόγιο" (/calendar),
//     "Οικονομικά" (/finance), "Ευρετήριο" (/settings), in that order; the link of the open screen has aria-current="page"
//   header mark: a link to /today whose accessible name is "Nomodesk" followed by the practice name, and inside it the element
//     that shows the practice name with a `title` equal to the full name (none while the name is not known)
import { cleanup, screen, waitFor } from "@testing-library/react";
import { http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API } from "../fixtures/demo-api";
import { installDemoApiW2 } from "../fixtures/demo-api-w2";
import { installOfficeApi } from "../fixtures/demo-api-w3-office";
import { norm, within } from "../fixtures/dom";
import { renderRouteW3Office } from "../fixtures/route-w3-office";
import { usePinnedBrowserClock } from "../fixtures/w2-dom";
import { server } from "../setup/server";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const ITEMS = [
  { label: "Σήμερα", href: "/today" },
  { label: "Φάκελοι", href: "/register" },
  { label: "Ημερολόγιο", href: "/calendar" },
  { label: "Οικονομικά", href: "/finance" },
  { label: "Ευρετήριο", href: "/settings" },
] as const;

/** Each item opens its screen: the route a link leads to (Ευρετήριο redirects to its first section) and what shows there. */
const SCREENS = [
  { item: "Σήμερα", url: "/today" },
  { item: "Φάκελοι", url: "/register" },
  { item: "Ημερολόγιο", url: "/calendar" },
  { item: "Οικονομικά", url: "/finance" },
  { item: "Ευρετήριο", url: "/settings/categories" },
] as const;

const LONG_NAME = Array.from({ length: 8 }, () => "Θεοδωρίδου").join(" ").slice(0, 80);

describe("shell navigation", () => {
  usePinnedBrowserClock();

  it("AC-NAV-3: the header lists Σήμερα, Φάκελοι, Ημερολόγιο, Οικονομικά and Ευρετήριο in that order and each opens its screen with aria-current='page' on its own link", async () => {
    installOfficeApi();
    for (const screenOf of SCREENS) {
      cleanup();
      const rendered = await renderRouteW3Office(screenOf.url);
      expect(rendered.found, `a page exists at ${screenOf.url}`).toBe(true);
      const nav = await screen.findByRole("navigation", { name: "Κύρια πλοήγηση" });
      const links = within(nav).getAllByRole("link");
      expect(links.map((link) => norm(link.textContent)), `the items on ${screenOf.url}`).toEqual(ITEMS.map((item) => item.label));
      expect(links.map((link) => link.getAttribute("href"))).toEqual(ITEMS.map((item) => item.href));
      const current = links.filter((link) => link.getAttribute("aria-current") === "page");
      expect(current.map((link) => norm(link.textContent)), `the open item on ${screenOf.url}`).toEqual([screenOf.item]);
    }
  });
});

describe("shell practice name", () => {
  usePinnedBrowserClock();

  it("AC-NAV-5: the element that shows the practice name carries a title equal to the full name at 390 px (80 characters) and at 1440 px, the header link to /today is named 'Nomodesk' and the full name, and while GET /me is pending no title says 'undefined'", async () => {
    expect(LONG_NAME).toHaveLength(80);
    const cases = [
      { width: 390, name: LONG_NAME },
      { width: 1440, name: "Θεοδωρίδου & Συνεργάτες" },
    ];
    for (const row of cases) {
      cleanup();
      installDemoApiW2({ practiceName: row.name });
      const rendered = await renderRouteW3Office("/register");
      expect(rendered.found).toBe(true);
      const link = await screen.findByRole("link", { name: (name) => name.startsWith("Nomodesk") });
      expect(link, `the mark at ${row.width} px`).toHaveAttribute("href", "/today");
      expect(link).toHaveAccessibleName(`Nomodesk ${row.name}`);
      const shown = within(link).getByText(row.name);
      expect(shown, `the practice name carries its full text at ${row.width} px`).toHaveAttribute("title", row.name);
    }

    cleanup();
    installDemoApiW2();
    server.use(http.get(`${API}/me`, () => new Promise<never>(() => undefined)));
    const pending = await renderRouteW3Office("/register");
    expect(pending.found).toBe(true);
    await new Promise<void>((resolve) => (globalThis as unknown as { setImmediate: (run: () => void) => void }).setImmediate(resolve));
    await waitFor(() => expect(document.querySelector("main")).not.toBeNull());
    expect(Array.from(document.querySelectorAll("[title]")).filter((element) => /undefined/i.test(element.getAttribute("title") ?? ""))).toHaveLength(0);
  });
});
