// Builder tests of the keys of one-click time on a step row: a key per press, the key of a failure kept for its retry (also
// after the row was drawn again), and a replayed answer counted once.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { installDemoApiW2 } from "../../../test/fixtures/demo-api-w2";
import { KEY_FORMAT, installKeyedApi, keyText, type KeyedApiOptions } from "../../../test/fixtures/demo-api-w4";
import { literal, main, norm, within } from "../../../test/fixtures/dom";
import { renderRouteW2 } from "../../../test/fixtures/route-w2";
import { usePinnedBrowserClock } from "../../../test/fixtures/w2-dom";
import { makeTestQueryClient } from "../../../test/setup/render";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const TITLE = "Τελικό σχέδιο σύμβασης εκτελούντος — εργαστήριο αναλύσεων";

async function openToday(options: KeyedApiOptions, client = makeTestQueryClient()) {
  installDemoApiW2();
  const seen = installKeyedApi(options);
  const rendered = await renderRouteW2("/today", { client });
  await screen.findByRole("navigation", { name: "Κύρια πλοήγηση" });
  await screen.findByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ });
  await within(main()).findByRole("checkbox", { name: literal(TITLE) });
  return { seen, client, rendered };
}

const row = (): HTMLElement => {
  const box = within(main()).getByRole("checkbox", { name: literal(TITLE) });
  return (box.closest(".td-row") ?? box.parentElement) as HTMLElement;
};
const quickButton = (minutes: 15 | 30): HTMLElement =>
  within(main()).getAllByRole("button", { name: (name) => name.includes(TITLE) && name.includes(String(minutes)) && !/ξανά/.test(name) })[0] as HTMLElement;

describe("keys of one-click time", () => {
  usePinnedBrowserClock();

  it("makes a key for each of two presses in a row and records both", async () => {
    const { seen } = await openToday({});
    const button = quickButton(15);
    await userEvent.click(button);
    await userEvent.click(button);
    await waitFor(() => expect(seen.quickTime).toHaveLength(2));
    const [first, second] = seen.quickTime as [(typeof seen.quickTime)[number], (typeof seen.quickTime)[number]];
    expect(keyText(first)).toMatch(KEY_FORMAT);
    expect(keyText(second)).toMatch(KEY_FORMAT);
    expect(keyText(second)).not.toBe(keyText(first));
    expect([first.outcome, second.outcome]).toEqual(["written", "written"]);
    await waitFor(() => expect(norm(row().textContent)).toContain("καταγράφηκαν 30′ σήμερα"));
  });

  it("sends the key of the failed press when the row is drawn again before the retry", async () => {
    const first = await openToday({ dropFirstQuickTime: true });
    await userEvent.click(quickButton(15));
    await waitFor(() => expect(norm(row().textContent)).toContain("Δεν ξέρουμε αν καταγράφηκαν 15′"));
    first.rendered.unmount();

    const seen = first.seen;
    await renderRouteW2("/today", { client: first.client });
    await within(main()).findByRole("checkbox", { name: literal(TITLE) });
    await userEvent.click(within(row()).getByRole("button", { name: /^Δοκιμή ξανά/ }));
    await waitFor(() => expect(seen.quickTime).toHaveLength(2));
    expect(keyText(seen.quickTime[1]!)).toBe(keyText(seen.quickTime[0]!));
    expect(seen.quickTime[1]!.body).toEqual(seen.quickTime[0]!.body);
  });

  it("counts a replayed answer once: the notice goes, the row shows one press and no second request is made", async () => {
    const { seen } = await openToday({ dropFirstQuickTime: true });
    await userEvent.click(quickButton(15));
    await waitFor(() => expect(norm(row().textContent)).toContain("Δεν ξέρουμε αν καταγράφηκαν 15′"));
    await userEvent.click(within(row()).getByRole("button", { name: /^Δοκιμή ξανά/ }));
    await waitFor(() => expect(seen.quickTime.map((write) => write.outcome)).toEqual(["dropped", "replayed"]));
    await waitFor(() => expect(norm(row().textContent)).not.toContain("Δεν ξέρουμε αν καταγράφηκαν"));
    await waitFor(() => expect(norm(row().textContent)).toContain("καταγράφηκαν 15′ σήμερα"));
    expect(norm(row().textContent)).not.toContain("καταγράφηκαν 30′");
    expect(within(row()).queryByRole("button", { name: /^Δοκιμή ξανά/ })).toBeNull();
    expect(seen.quickTime).toHaveLength(2);
  });
});
