// Wave 3 acceptance, the iCal subscription panel on Ημερολόγιο. Component level: /calendar is rendered by its route path
// inside the signed-in layout (the page mounts the panel), with the three /me/calendar-feed routes served by MSW
// (fixtures/demo-api-w3-office.ts). "After a reload" is a new render with a new query cache against the same API state.
//
// Vocabulary the panel must offer (S-WEB-23; SPEC section 4.10):
//   the panel is named "Συνδρομή iCal": a button of that name that opens it (aria-expanded) or a panel that is open already
//   without a feed: the text "Χωρίς σύνδεσμο" and a button "Δημιουργία συνδέσμου"
//   after creating: the URL as text or as the value of a read-only field, a button "Αντιγραφή", a link whose href is the URL
//     with its scheme replaced by webcal://, and the sentence "Όποιος έχει τον σύνδεσμο βλέπει τις προθεσμίες και τα βήματά σας
//     χωρίς κωδικό."
//   with a feed (and the URL no longer known): the text "Ενεργός σύνδεσμος από 14/12/2026" and buttons "Νέος σύνδεσμος" and
//     "Κατάργηση"; "Κατάργηση" asks in a dialog whose confirm button also starts with "Κατάργηση" and whose cancel is "Άκυρο"
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FEED_TOKEN, FEED_URL, installOfficeApi } from "../fixtures/demo-api-w3-office";
import { main, norm, within } from "../fixtures/dom";
import { renderRouteW3Office } from "../fixtures/route-w3-office";
import { usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const WARNING = "Όποιος έχει τον σύνδεσμο βλέπει τις προθεσμίες και τα βήματά σας χωρίς κωδικό.";
const WEBCAL_URL = FEED_URL.replace(/^https?:/, "webcal:");

async function openCalendar() {
  const rendered = await renderRouteW3Office("/calendar");
  expect(rendered.found, "a page exists at /calendar").toBe(true);
  await screen.findByRole("heading", { level: 1, name: "Δεκέμβριος 2026" });
}

/** Opens the panel when it is a disclosure that is closed; a panel that is open already is left as it is. */
async function openPanel(): Promise<void> {
  const toggle = screen.queryByRole("button", { name: /^Συνδρομή iCal/ });
  if (toggle && toggle.getAttribute("aria-expanded") === "false") await userEvent.click(toggle);
}

const urlShown = (): boolean => screen.queryByDisplayValue(FEED_URL) !== null || screen.queryByText(FEED_URL) !== null;

describe("Συνδρομή iCal", () => {
  usePinnedBrowserClock();

  it("AC-ICAL-7: without a feed the panel creates one and shows its URL once with 'Αντιγραφή', a webcal:// link and the warning; after a reload only 'Ενεργός σύνδεσμος από 14/12/2026' with 'Νέος σύνδεσμος' and 'Κατάργηση' shows, and 'Κατάργηση', confirmed, returns it to 'Χωρίς σύνδεσμο'", async () => {
    const api = installOfficeApi();
    await openCalendar();
    await openPanel();
    expect(await screen.findByText(/Χωρίς σύνδεσμο/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Δημιουργία συνδέσμου" }));

    await waitFor(() => expect(urlShown(), "the URL is shown after creating").toBe(true));
    expect(api.feedActive()).toBe(true);
    expect(api.count("POST", "/me/calendar-feed")).toBe(1);
    expect(within(main()).getByRole("button", { name: /^Αντιγραφή/ })).toBeInTheDocument();
    const webcal = within(main())
      .getAllByRole("link")
      .find((link) => link.getAttribute("href") === WEBCAL_URL);
    expect(webcal, "a link to the same URL with the scheme webcal://").toBeDefined();
    expect(norm(main().textContent)).toContain(WARNING);

    // After a reload: a new render with a new cache. The URL is gone from the page; the status stays.
    cleanup();
    await openCalendar();
    await openPanel();
    expect(await screen.findByText(/Ενεργός σύνδεσμος από 14\/12\/2026/)).toBeInTheDocument();
    expect(urlShown(), "the URL is not shown after a reload").toBe(false);
    expect(norm(document.body.textContent)).not.toContain(FEED_TOKEN);
    expect(document.body.innerHTML).not.toContain(FEED_TOKEN);
    expect(within(main()).getByRole("button", { name: "Νέος σύνδεσμος" })).toBeInTheDocument();

    // Cancelling the question revokes nothing; confirming revokes the feed and the panel offers a new one.
    await userEvent.click(within(main()).getByRole("button", { name: "Κατάργηση" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Άκυρο" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.count("DELETE", "/me/calendar-feed")).toBe(0);
    expect(api.feedActive()).toBe(true);

    await userEvent.click(within(main()).getByRole("button", { name: "Κατάργηση" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^Κατάργηση/ }));
    await waitFor(() => expect(api.count("DELETE", "/me/calendar-feed")).toBe(1));
    expect(await screen.findByText(/Χωρίς σύνδεσμο/)).toBeInTheDocument();
    expect(api.feedActive()).toBe(false);
    expect(within(main()).getByRole("button", { name: "Δημιουργία συνδέσμου" })).toBeInTheDocument();
  });
});
