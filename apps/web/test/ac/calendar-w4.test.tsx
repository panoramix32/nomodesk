// Wave 4 acceptance, the view of Ημερολόγιο in the address. Component level: /calendar is rendered by its route path inside the
// signed-in layout with the demo seed on the reference day 14/12/2026 and GET /calendar and GET /business-date served by MSW
// (fixtures/demo-api-w3-office.ts). `next/navigation` is the reactive one of fixtures/nav-w4.ts: a `router.replace` changes
// the address the screen reads, and a push and a replace are told apart. The browser clock is pinned to 2031.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installOfficeApi } from "../fixtures/demo-api-w3-office";
import { main, norm, within } from "../fixtures/dom";
import { address, navLog, resetNavLog } from "../fixtures/nav-w4";
import { renderRouteW3Office } from "../fixtures/route-w3-office";
import { usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/nav-w4")).navigationModuleW4);

const toggle = (name: "Μήνας" | "Εβδομάδα"): HTMLElement => within(main()).getByRole("button", { name });
const pressed = (name: "Μήνας" | "Εβδομάδα"): string | null => toggle(name).getAttribute("aria-pressed");

async function open(url: string): Promise<void> {
  installOfficeApi();
  const rendered = await renderRouteW3Office(url);
  expect(rendered.found, "a page exists at /calendar").toBe(true);
  await screen.findByRole("navigation", { name: "Κύρια πλοήγηση" });
  await screen.findByRole("heading", { level: 1 });
}

/** The rows of the week view: one per day, each starting with the weekday and the date as dd/12. */
const weekRows = (): HTMLElement[] =>
  Array.from(main().querySelectorAll<HTMLElement>('li, tr, [role="row"]')).filter((element) => /^[^\d]{0,20}\d{2}\/12(?!\d)/.test(norm(element.textContent)));

describe("the calendar view in the address", () => {
  usePinnedBrowserClock();
  beforeEach(() => resetNavLog());

  it("AC-CAL-7: '/calendar?view=week' shows the 7 rows of the week with 'Εβδομάδα' pressed and 'Μήνας' makes the address '/calendar?view=month', 'Εβδομάδα' on '/calendar' replaces the address with '/calendar?view=week' without a new history entry, and '/calendar?view=year' shows December 2026", async () => {
    // 1. the view is read from the address
    await open("/calendar?view=week");
    await waitFor(() => expect(weekRows().map((row) => /(\d{2})\/12/.exec(norm(row.textContent))?.[1])).toEqual(["14", "15", "16", "17", "18", "19", "20"]));
    expect(pressed("Εβδομάδα"), "Εβδομάδα is pressed").toBe("true");
    expect(pressed("Μήνας")).toBe("false");

    await userEvent.click(toggle("Μήνας"));
    await waitFor(() => expect(address()).toBe("/calendar?view=month"));
    await screen.findByRole("heading", { level: 1, name: "Δεκέμβριος 2026" });
    await waitFor(() => expect(within(main()).queryAllByRole("grid").length + within(main()).queryAllByRole("table").length).toBeGreaterThan(0));
    expect(weekRows(), "the week rows are gone").toHaveLength(0);
    expect(pressed("Μήνας"), "Μήνας is pressed").toBe("true");

    // 2. a change of view replaces the address and adds no history entry
    cleanup();
    resetNavLog();
    await open("/calendar");
    expect(address()).toBe("/calendar");
    const entriesBefore = navLog.pushes.length;
    await userEvent.click(toggle("Εβδομάδα"));
    await waitFor(() => expect(address()).toBe("/calendar?view=week"));
    expect(navLog.pushes.length, "the history of the browser holds as many entries as before the press").toBe(entriesBefore);
    expect(navLog.replaces.at(-1)).toBe("/calendar?view=week");
    await waitFor(() => expect(weekRows()).toHaveLength(7));

    // 3. a view the calendar does not know means the month
    cleanup();
    resetNavLog();
    await open("/calendar?view=year");
    await screen.findByRole("heading", { level: 1, name: "Δεκέμβριος 2026" });
    expect(pressed("Μήνας"), "Μήνας is pressed for an unknown view").toBe("true");
    expect(weekRows()).toHaveLength(0);
  });
});
