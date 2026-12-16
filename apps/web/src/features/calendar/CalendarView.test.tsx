// Builder tests of the calendar view in the address: what a press writes (a replace, never a push), what Back and a reload
// show, and what the month buttons leave in the address. The reactive `next/navigation` of the wave 4 fixtures stands in for
// the router; texts come from the Greek catalogue.
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import calendar from "../../../messages/el/calendar.json";
import { installOfficeApi } from "../../../test/fixtures/demo-api-w3-office";
import { main, within } from "../../../test/fixtures/dom";
import { address, navLog, navigationModuleW4, resetNavLog } from "../../../test/fixtures/nav-w4";
import { renderRouteW3Office } from "../../../test/fixtures/route-w3-office";
import { usePinnedBrowserClock } from "../../../test/fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/nav-w4")).navigationModuleW4);

const toggle = (name: string) => within(main()).getByRole("button", { name });
const pressed = (name: string) => toggle(name).getAttribute("aria-pressed");

async function open(url: string) {
  installOfficeApi();
  const rendered = await renderRouteW3Office(url);
  expect(rendered.found).toBe(true);
  await screen.findByRole("button", { name: calendar.view.week });
}

/** What Back or Forward does to the address: the router of the fixture moves without the screen asking. */
const moveAddress = (to: string) => act(() => navigationModuleW4.useRouter().replace(to));

describe("the calendar view in the address", () => {
  usePinnedBrowserClock();
  beforeEach(() => {
    cleanup();
    resetNavLog();
  });

  it("writes every change of view with a replace and never with a push, so Back leaves the calendar", async () => {
    await open("/calendar");
    await userEvent.click(toggle(calendar.view.week));
    await userEvent.click(toggle(calendar.view.month));
    await userEvent.click(toggle(calendar.view.week));
    expect(navLog.pushes).toEqual([]);
    expect(navLog.replaces).toEqual(["/calendar?view=week", "/calendar?view=month", "/calendar?view=week"]);
    expect(address()).toBe("/calendar?view=week");
  });

  it("keeps the view in the address through month navigation and the today button", async () => {
    await open("/calendar?view=week");
    expect(pressed(calendar.view.week)).toBe("true");
    await userEvent.click(within(main()).getByRole("button", { name: calendar.nav.next }));
    await userEvent.click(within(main()).getByRole("button", { name: calendar.nav.today }));
    await userEvent.click(within(main()).getByRole("button", { name: calendar.nav.previous }));
    expect(address()).toBe("/calendar?view=week");
    expect(navLog.replaces).toEqual([]);
    expect(navLog.pushes).toEqual([]);
    expect(pressed(calendar.view.week)).toBe("true");
  });

  it("follows the address when it changes without a press, as Back and Forward do", async () => {
    await open("/calendar");
    expect(pressed(calendar.view.month)).toBe("true");
    moveAddress("/calendar?view=week");
    await waitFor(() => expect(pressed(calendar.view.week)).toBe("true"));
    moveAddress("/calendar");
    await waitFor(() => expect(pressed(calendar.view.month)).toBe("true"));
    moveAddress("/calendar?view=nonsense");
    await waitFor(() => expect(pressed(calendar.view.month)).toBe("true"));
  });

  it("keeps other query parameters when the view is written", async () => {
    await open("/calendar?from=ical&view=month");
    await userEvent.click(toggle(calendar.view.week));
    expect(address()).toBe("/calendar?from=ical&view=week");
  });
});
