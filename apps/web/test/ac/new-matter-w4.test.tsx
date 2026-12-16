// Wave 4 acceptance, a practice without categories on Νέος φάκελος and on the ready screen. Component level: /matters/new and
// /ready are rendered by their route path inside the signed-in layout with the demo seed, over which the API answers
// GET /categories with an empty list and GET /practice/summary with 0 categories and 0 templates (fixtures/demo-api-w4.ts),
// as `create-admin` leaves a practice. MT is an administrator, NP is not.
import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { installDemoApiW2 } from "../fixtures/demo-api-w2";
import { installEmptyPractice } from "../fixtures/demo-api-w4";
import { literal, main, norm, within } from "../fixtures/dom";
import { renderRouteW2 } from "../fixtures/route-w2";
import { usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const NOTICE = "Δεν υπάρχουν ακόμη κατηγορίες";
const ASK_ADMIN = "Ζητήστε από διαχειριστή του γραφείου να προσθέσει κατηγορίες";
const LINK = /Ευρετήριο\s*›\s*Κατηγορίες/;
const OPEN_BUTTON = "Άνοιγμα φακέλου";

async function open(url: string, user: "MT" | "NP", firstLogin = false) {
  installDemoApiW2({ user, firstLogin });
  installEmptyPractice();
  const rendered = await renderRouteW2(url);
  expect(rendered.found, `a page exists at ${url}`).toBe(true);
  await screen.findByRole("navigation", { name: "Κύρια πλοήγηση" });
}

/** Every link under `root` whose address is a path under /settings. */
const settingsLinks = (root: HTMLElement): string[] =>
  within(root)
    .queryAllByRole("link")
    .map((link) => link.getAttribute("href") ?? "")
    .filter((href) => /^\/settings(\/|$)/.test(href));

/** Offers what the criterion says to an administrator and to anyone else, inside `root`. */
async function expectGuidance(root: HTMLElement, user: "MT" | "NP"): Promise<void> {
  if (user === "MT") {
    await waitFor(() => expect(within(root).queryByRole("link", { name: LINK }), "the link to Ευρετήριο › Κατηγορίες").not.toBeNull());
    expect(within(root).getByRole("link", { name: LINK })).toHaveAttribute("href", "/settings/categories");
    expect(norm(root.textContent), "an administrator is not told to ask one").not.toContain(ASK_ADMIN);
  } else {
    await waitFor(() => expect(norm(root.textContent), "the sentence that asks an administrator").toContain(ASK_ADMIN));
    expect(settingsLinks(root), "0 links to a path under /settings").toEqual([]);
    expect(within(root).queryByRole("link", { name: LINK })).toBeNull();
  }
}

describe("a practice without categories", () => {
  usePinnedBrowserClock();

  for (const user of ["MT", "NP"] as const) {
    it(`AC-NEWM-13: on /matters/new ${user} sees 'Δεν υπάρχουν ακόμη κατηγορίες' in place of the category index, no enabled 'Άνοιγμα φακέλου', and ${user === "MT" ? "the link 'Ευρετήριο › Κατηγορίες'" : "the sentence that asks an administrator, with no link under /settings"}`, async () => {
      await open("/matters/new", user);
      await screen.findByText(literal(NOTICE));
      const root = main();
      expect(within(root).queryByRole("radiogroup", { name: /^Νομική κατηγορία/ }), "the category index is not there").toBeNull();
      const enabled = within(root)
        .queryAllByRole("button", { name: OPEN_BUTTON })
        .filter((button) => !(button as HTMLButtonElement).disabled && button.getAttribute("aria-disabled") !== "true");
      expect(enabled, "no enabled Άνοιγμα φακέλου").toHaveLength(0);
      await expectGuidance(root, user);
    });

    it(`AC-NEWM-13: on /ready the first panel counts 0 categories and carries ${user === "MT" ? "the link to Ευρετήριο › Κατηγορίες" : "the sentence that asks an administrator, with no link under /settings"} for ${user}`, async () => {
      await open("/ready", user, true);
      const list = await screen.findByRole("list", { name: "Τι υπάρχει ήδη στο γραφείο" });
      const first = within(list).getAllByRole("listitem")[0] as HTMLElement;
      await waitFor(() => expect(norm(first.textContent)).toMatch(/^0\s+νομικές κατηγορίες/));
      await expectGuidance(first, user);
    });
  }
});
