// Builder tests of the calendar screen: what is asked of the API per navigation, where focus goes across a month edge, and
// what a failed range looks like. The API is the office fixture of the wave 3 tests.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API, problem } from "../../../test/fixtures/demo-api";
import { installOfficeApi } from "../../../test/fixtures/demo-api-w3-office";
import { main, within } from "../../../test/fixtures/dom";
import { renderRouteW3Office } from "../../../test/fixtures/route-w3-office";
import { usePinnedBrowserClock } from "../../../test/fixtures/w2-dom";
import { server } from "../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const DECEMBER = "2026-11-30..2027-01-03";
const JANUARY = "2026-12-28..2027-01-31";

async function openCalendar() {
  const api = installOfficeApi();
  const rendered = await renderRouteW3Office("/calendar");
  expect(rendered.found).toBe(true);
  await screen.findByRole("heading", { level: 1, name: "Δεκέμβριος 2026" });
  await waitFor(() => expect(api.calendarRanges()).toEqual([DECEMBER]));
  return api;
}

const grid = () => screen.getByRole("grid");
const day = (long: string) => within(grid()).getByRole("button", { name: (name) => name.startsWith(long) });

describe("calendar requests", () => {
  usePinnedBrowserClock();

  it("asks once for the visible weeks and not again while the selection moves inside the month", async () => {
    const api = await openCalendar();
    day("Δευτέρα 14 Δεκεμβρίου 2026").focus();
    await userEvent.keyboard("{ArrowRight}{ArrowDown}{Home}{End}{ArrowLeft}");
    await userEvent.click(day("Τετάρτη 23 Δεκεμβρίου 2026"));
    expect(api.calendarRanges()).toEqual([DECEMBER]);
  });

  it("does not read the audited Σήμερα route and reads the business date from its own route", async () => {
    const requests: string[] = [];
    const listener = ({ request }: { request: Request }) => void requests.push(new URL(request.url).pathname);
    server.events.on("request:start", listener);
    await openCalendar();
    server.events.removeListener("request:start", listener);
    expect(requests).toContain("/business-date");
    expect(requests).not.toContain("/today");
  });

  it("moves to January on an arrow across the month edge with one more request and focus on the new day", async () => {
    const api = await openCalendar();
    await userEvent.click(day("Πέμπτη 31 Δεκεμβρίου 2026"));
    await userEvent.keyboard("{ArrowRight}");
    await screen.findByRole("heading", { level: 1, name: "Ιανουάριος 2027" });
    await waitFor(() => expect(day("Παρασκευή 1 Ιανουαρίου 2027")).toHaveFocus());
    expect(api.calendarRanges()).toEqual([DECEMBER, JANUARY]);
    expect(within(grid()).getAllByRole("button").filter((button) => button.getAttribute("tabindex") === "0")).toHaveLength(1);
  });

  it("changes month with PageDown and PageUp and keeps focus in the grid", async () => {
    await openCalendar();
    day("Δευτέρα 14 Δεκεμβρίου 2026").focus();
    await userEvent.keyboard("{PageDown}");
    await waitFor(() => expect(day("Πέμπτη 14 Ιανουαρίου 2027")).toHaveFocus());
    await userEvent.keyboard("{PageUp}");
    await waitFor(() => expect(day("Δευτέρα 14 Δεκεμβρίου 2026")).toHaveFocus());
  });
});

describe("calendar failures", () => {
  usePinnedBrowserClock();

  it("keeps the grid on screen when a range fails and answers the retry with the month", async () => {
    await openCalendar();
    server.use(http.get(`${API}/calendar`, () => problem(400, "validation")));
    await userEvent.click(within(main()).getByRole("button", { name: "Επόμενος μήνας" }));
    await screen.findByRole("heading", { level: 1, name: "Ιανουάριος 2027" });
    const retry = await within(main()).findByRole("button", { name: "Δοκιμάστε ξανά" });
    expect(within(grid()).getAllByRole("button")).toHaveLength(35);
    installOfficeApi();
    await userEvent.click(retry);
    await waitFor(() => expect(within(main()).queryByRole("button", { name: "Δοκιμάστε ξανά" })).toBeNull());
    await waitFor(() => expect(day("Τρίτη 12 Ιανουαρίου 2027").getAttribute("aria-label")).toMatch(/1 βήμα/));
    cleanup();
  });
});
