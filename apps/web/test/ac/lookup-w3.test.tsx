// Wave 3 acceptance, the lookup palette: client rows carry the client's next step. Component level: /register is rendered by its
// route path inside the signed-in layout with the demo seed and the wave 2 reads served by MSW (fixtures/demo-api-w2.ts, whose
// lookup answer carries `nextStep` on its clients, the earliest dated open step among the client's active matters). The browser
// clock is pinned to 2031: the palette words dates against the `businessDate` of its own answer. /register does not ask
// GET /today, so any request to it comes from the palette.
//
// Vocabulary the palette must offer: a client option holds "<n> ενεργοί · <m> αρχειοθετημένοι" and, when the client has a
// dated open step, a line that starts with "Επόμενο:" followed by the step title and " · " and the due wording of a matter row
// ("εκπρόθεσμο από 11/12", "σήμερα", "αύριο", or the date in full); a client without such a step has no "Επόμενο" in its option.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ACTIONS } from "../fixtures/demo-data";
import { clientByShort } from "../fixtures/demo-api";
import { installDemoApiW2 } from "../fixtures/demo-api-w2";
import { norm, within } from "../fixtures/dom";
import { renderRouteW2 } from "../fixtures/route-w2";
import { usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const CODE = /^Φ-\d{4}\/\d{3}/;
const optionsOf = (dialog: HTMLElement): HTMLElement[] => within(dialog).getAllByRole("option");
const clientOption = (dialog: HTMLElement, name: string): HTMLElement | undefined =>
  optionsOf(dialog).find((option) => !CODE.test(norm(option.textContent).slice(0, 12)) && norm(option.textContent).includes(name));

describe("lookup: client rows", () => {
  usePinnedBrowserClock();

  it("AC-LOOKUP-11: typing 'βορ' shows on the ΒΟΡΤΥΠ row '2 ενεργοί · 2 αρχειοθετημένοι' and an 'Επόμενο:' line with the next step of Φ-2026/041 overdue since 11/12, 'τσολάκης' shows no 'Επόμενο' on its row, no row says 'βήμα', and the palette asks GET /today never", async () => {
    const api = installDemoApiW2();
    const rendered = await renderRouteW2("/register");
    expect(rendered.found, "a page exists at /register").toBe(true);
    await screen.findByRole("heading", { level: 1, name: "Φάκελοι" });

    await userEvent.click(screen.getAllByRole("button", { name: /Πελάτης ή φάκελος/ })[0] as HTMLElement);
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByRole("combobox");
    await userEvent.type(input, "βορ");
    const vortyp = clientByShort("ΒΟΡΤΥΠ");
    const row = await waitFor(() => {
      const found = clientOption(dialog, vortyp.name);
      expect(found, "the row of the client ΒΟΡΤΥΠ").toBeDefined();
      return found as HTMLElement;
    });
    const text = norm(row.textContent);
    expect(text).toContain("2 ενεργοί · 2 αρχειοθετημένοι");
    const nextStep = ACTIONS.find((a) => a.m === "m1" && a.due === "2026-12-11") as (typeof ACTIONS)[number];
    expect(text, "a line that starts with Επόμενο:").toContain("Επόμενο:");
    expect(text).toContain(nextStep.t);
    expect(text).toContain("εκπρόθεσμο από 11/12");
    expect(text, "the short date, not the long one").not.toContain("11/12/2026");
    expect(text.indexOf("Επόμενο:")).toBeLessThan(text.indexOf(nextStep.t));

    await userEvent.clear(input);
    await userEvent.type(input, "τσολάκης");
    const tsolakis = clientByShort("Τσολάκης");
    const quiet = await waitFor(() => {
      const found = clientOption(dialog, tsolakis.name);
      expect(found, "the row of Ευστάθιος Τσολάκης").toBeDefined();
      return found as HTMLElement;
    });
    expect(norm(quiet.textContent)).not.toContain("Επόμενο");

    for (const option of optionsOf(dialog)) expect(norm(option.textContent).toLocaleLowerCase("el-GR"), "no row says βήμα").not.toContain("βήμα");
    expect(api.requests.filter((request) => request === "GET /today")).toHaveLength(0);
    expect(api.requests.filter((request) => request === "GET /lookup").length).toBeGreaterThan(0);
  });
});
