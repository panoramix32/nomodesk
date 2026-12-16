// Wave 3 acceptance, the data controls of a client card and "my data" on /account. Component level: the client card and the
// account page are rendered by their route path inside the signed-in layout, with the demo seed and the data-subject
// routes served by MSW (fixtures/demo-api-w3-admin.ts: export answers a zip, deletion checks the typed name).
// The export download is accepted in any of the ways a browser can do it: a link to the export URL of the API, a request
// to it, a programmatic anchor click or `window.open`. A deletion that never happens is seen as the absence of any write.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { API, ids } from "../fixtures/demo-api";
import { installAdminApi } from "../fixtures/demo-api-w3-admin";
import { main, norm, within } from "../fixtures/dom";
import { renderRouteW3 } from "../fixtures/route-w3-admin";
import { activeElement, usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const CLINIC = "Ιατρικό Κέντρο Καλαμαριάς Ι.Κ.Ε.";
const VORTYP = "Βορειοελλαδική Τυποποίηση Τροφίμων Α.Ε.";

async function openCard(url: string) {
  const rendered = await renderRouteW3(url);
  expect(rendered.found, `a page exists at ${url}`).toBe(true);
  return rendered as Extract<typeof rendered, { found: true }>;
}

describe("client deletion", () => {
  usePinnedBrowserClock();
  afterEach(() => vi.restoreAllMocks());

  it("AC-GDPR-7: 'Διαγραφή πελάτη' on the card of Ιατρικό Κέντρο Καλαμαριάς opens a dialog with focus inside, the count '2 φάκελοι', 'Οριστική διαγραφή' disabled until the exact name is typed, and Escape closes it with focus back on the button and nothing deleted", async () => {
    const api = installAdminApi();
    await openCard(`/clients/${ids.client("c4")}`);
    await screen.findByRole("heading", { level: 1, name: CLINIC });
    const trigger = await within(main()).findByRole("button", { name: "Διαγραφή πελάτη" });
    await userEvent.click(trigger);

    const dialog = await screen.findByRole("dialog");
    expect(dialog.contains(document.activeElement), "focus is inside the dialog").toBe(true);
    expect(norm(dialog.textContent)).toContain("2 φάκελοι");
    const confirm = within(dialog).getByRole("button", { name: "Οριστική διαγραφή" });
    const typed = within(dialog).getByRole("textbox");
    expect(confirm).toBeDisabled();

    await userEvent.type(typed, "Ιατρικό Κέντρο Καλαμαριάς Ι.Κ.Ε");
    expect(confirm, "without the last dot").toBeDisabled();
    await userEvent.clear(typed);
    await userEvent.type(typed, CLINIC.toLocaleLowerCase("el-GR"));
    expect(confirm, "in lower case").toBeDisabled();
    await userEvent.clear(typed);
    await userEvent.type(typed, CLINIC);
    expect(confirm, "the exact name").toBeEnabled();

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(trigger).toHaveFocus();
    expect(activeElement()).toBe(trigger);
    expect(api.writes(), "nothing was sent to the API").toEqual([]);
  });
});

describe("data controls and my data", () => {
  usePinnedBrowserClock();
  afterEach(() => vi.restoreAllMocks());

  it("AC-GDPR-8: on the card of ΒΟΡΤΥΠ MT sees 'Διαχείριση δεδομένων' with 'Εξαγωγή δεδομένων' (a .zip download) and 'Διαγραφή πελάτη' and NP sees neither, and both find 'Λήψη των δεδομένων μου' on /account", async () => {
    const exportUrl = `${API}/clients/${ids.client("c1")}/export`;
    for (const user of ["MT", "NP"] as const) {
      const api = installAdminApi({ user });
      const downloads: string[] = [];
      vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
        downloads.push(this.href);
      });
      vi.spyOn(window, "open").mockImplementation((url) => {
        downloads.push(String(url));
        return null;
      });

      const card = await openCard(`/clients/${ids.client("c1")}`);
      await screen.findByRole("heading", { level: 1, name: VORTYP });
      if (user === "MT") {
        await within(main()).findByText("Διαχείριση δεδομένων");
        expect(within(main()).getByRole("button", { name: "Διαγραφή πελάτη" })).toBeInTheDocument();
        const exporter = within(main()).queryAllByRole("link", { name: "Εξαγωγή δεδομένων" })[0] ?? within(main()).getByRole("button", { name: "Εξαγωγή δεδομένων" });
        if (exporter.tagName === "A") {
          expect(exporter).toHaveAttribute("href", exportUrl);
        } else {
          await userEvent.click(exporter);
          await waitFor(() => expect(downloads.includes(exportUrl) || api.requests.includes(`GET /clients/${ids.client("c1")}/export`)).toBe(true));
        }
      } else {
        await waitFor(() => expect(api.answered("GET /me")).toBe(true));
        expect(within(main()).queryByText("Διαχείριση δεδομένων")).toBeNull();
        expect(within(main()).queryByText("Εξαγωγή δεδομένων")).toBeNull();
        expect(within(main()).queryByRole("button", { name: "Διαγραφή πελάτη" })).toBeNull();
      }
      card.unmount();

      const account = await openCard("/account");
      await screen.findByRole("navigation", { name: "Κύρια πλοήγηση" });
      expect(await within(main()).findByText("Λήψη των δεδομένων μου"), `${user} finds the download of own data`).toBeInTheDocument();
      account.unmount();
      vi.restoreAllMocks();
    }
  });
});
