// Wave 3 acceptance, the legal pages. Component level: /legal/terms, /legal/privacy and /legal/cookies are rendered without a
// session inside the public layout (GET /me answers 401 and nothing may send the visitor to the sign-in page), the footer
// of the sign-in page and the account page link to them. The wording of the criteria is matched by the Greek legal terms
// (υπεύθυνος επεξεργασίας, εκτελών την επεξεργασία, αυστηρά απαραίτητο), not by whole sentences.
import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { installDemoApi } from "../fixtures/demo-api";
import { installAdminApi } from "../fixtures/demo-api-w3-admin";
import { main, norm, within } from "../fixtures/dom";
import { nav, renderRouteW3 } from "../fixtures/route-w3-admin";
import { GREEK_LETTERS, usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const PAGES = ["/legal/terms", "/legal/privacy", "/legal/cookies"] as const;

const hrefs = (): string[] => screen.getAllByRole("link").map((link) => link.getAttribute("href") ?? "");

/** The sentences of the page (split on full stops and line ends) that match every pattern. */
const sentencesWith = (text: string, ...patterns: RegExp[]): string[] =>
  text.split(/[.;\n]+/).filter((sentence) => patterns.every((pattern) => pattern.test(sentence)));

describe("legal pages", () => {
  usePinnedBrowserClock();

  it("AC-LEGAL-1: a visitor without a session opens terms, privacy and cookies from the sign-in footer in Greek with a heading each, the privacy page names the controller, the processor, no analytics and the export and deletion rights, and /account links to the same pages", async () => {
    installDemoApi({ user: null });
    const signin = await renderRouteW3("/signin");
    expect(signin.found, "a page exists at /signin").toBe(true);
    await screen.findByRole("button", { name: "Είσοδος" });
    for (const page of PAGES) expect(hrefs(), `the sign-in page links to ${page}`).toContain(page);
    if (signin.found) signin.unmount();

    const headings: string[] = [];
    for (const page of PAGES) {
      const rendered = await renderRouteW3(page);
      expect(rendered.found, `a page exists at ${page}`).toBe(true);
      const title = await screen.findByRole("heading", { level: 1 });
      expect(screen.getAllByRole("heading", { level: 1 }), `one h1 on ${page}`).toHaveLength(1);
      expect(title.textContent ?? "", `a Greek heading on ${page}`).toMatch(GREEK_LETTERS);
      headings.push(norm(title.textContent));
      expect(nav.history, `${page} does not send a visitor without a session to sign in`).toEqual([]);

      const text = norm(main().textContent);
      if (page === "/legal/privacy") {
        expect(text, "the practice as controller").toMatch(/υπεύθυν\S*\s+επεξεργασίας/i);
        expect(text, "the host as processor").toMatch(/εκτελ\S*\s+(την\s+)?επεξεργασία/i);
        expect(sentencesWith(text, /analytics|αναλυτικ|στατιστικ|παρακολούθησ/i, /\bδεν\b|χωρίς|καμία|κανένα/i), "a sentence that says there is no analytics").not.toHaveLength(0);
        expect(text, "the export right").toMatch(/εξαγωγ/i);
        expect(text, "the deletion right").toMatch(/διαγραφ/i);
      }
      if (page === "/legal/cookies") {
        expect(text, "only a strictly necessary cookie").toMatch(/(αυστηρ\S*|απολύτως)\s+απαραίτητ/i);
        expect(text, "the session cookie").toMatch(/συνεδρίας|session/i);
      }
      if (rendered.found) rendered.unmount();
    }
    expect(new Set(headings).size, "each page has a heading of its own").toBe(3);

    installAdminApi();
    const account = await renderRouteW3("/account");
    expect(account.found, "a page exists at /account").toBe(true);
    await screen.findByRole("navigation", { name: "Κύρια πλοήγηση" });
    await within(main()).findByRole("heading", { level: 1 });
    for (const page of PAGES) await waitFor(() => expect(hrefs(), `/account links to ${page}`).toContain(page));
  });
});
