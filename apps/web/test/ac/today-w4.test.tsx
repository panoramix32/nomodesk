// Wave 4 acceptance, one-click time on Σήμερα with the Idempotency-Key. Component level: /today is rendered by its route
// path inside the signed-in layout with the demo seed served by MSW; the keyed answers of the quick-time route (a request
// that repeats a key gets the stored answer and writes nothing) and the dropped connection come from fixtures/demo-api-w4.ts.
// The tests read what the page sent (the header and the minutes of every request) and what the row shows.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { installDemoApiW2 } from "../fixtures/demo-api-w2";
import { KEY_FORMAT, installKeyedApi, keyText, type KeyedApiOptions } from "../fixtures/demo-api-w4";
import { literal, main, norm, within } from "../fixtures/dom";
import { renderRouteW2 } from "../fixtures/route-w2";
import { usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const FINAL_DRAFT = "Τελικό σχέδιο σύμβασης εκτελούντος — εργαστήριο αναλύσεων";

async function openToday(options: KeyedApiOptions) {
  installDemoApiW2();
  const seen = installKeyedApi(options);
  const rendered = await renderRouteW2("/today");
  expect(rendered.found, "a page exists at /today").toBe(true);
  await screen.findByRole("navigation", { name: "Κύρια πλοήγηση" });
  await screen.findByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ });
  await within(main()).findByRole("checkbox", { name: literal(FINAL_DRAFT) });
  return seen;
}

/** The row of the step: the parent of its checkbox (the row holds the title, the meta line and the notice of a failure). */
const rowOfFinalDraft = (): HTMLElement => {
  const box = within(main()).getByRole("checkbox", { name: literal(FINAL_DRAFT) });
  return (box.closest(".td-row") ?? box.parentElement) as HTMLElement;
};
const quickButton = (minutes: 15 | 30): HTMLElement =>
  within(main()).getAllByRole("button", { name: (name) => name.includes(FINAL_DRAFT) && name.includes(String(minutes)) && !/ξανά/.test(name) })[0] as HTMLElement;
const rowText = (): string => norm(rowOfFinalDraft().textContent);

describe("one-click time on Σήμερα with the Idempotency-Key", () => {
  usePinnedBrowserClock();

  it("AC-TIME-7: +15′ whose answer is lost, 'Δοκιμή ξανά' and +15′ once more send 3 requests, the first 2 with the same key and minutes and the third with another key, and the row ends at 'καταγράφηκαν 30′ σήμερα'", async () => {
    const seen = await openToday({ dropFirstQuickTime: true });

    await userEvent.click(quickButton(15));
    await waitFor(() => expect(seen.quickTime).toHaveLength(1));
    const first = seen.quickTime[0]!;
    expect(keyText(first), "the first press sends an Idempotency-Key of 16 to 64 characters").toMatch(KEY_FORMAT);
    expect(first.body).toEqual({ minutes: 15 });
    expect(first.outcome, "the API stored the write and dropped the connection").toBe("dropped");
    await waitFor(() => expect(rowText()).toContain("Δεν ξέρουμε αν καταγράφηκαν 15′"));

    await userEvent.click(within(rowOfFinalDraft()).getByRole("button", { name: /^Δοκιμή ξανά/ }));
    await waitFor(() => expect(seen.quickTime).toHaveLength(2));
    const second = seen.quickTime[1]!;
    expect(keyText(second), "the retry sends the key of the failed press").toBe(keyText(first));
    expect(second.body, "the retry sends the same minutes").toEqual(first.body);
    await waitFor(() => expect(rowText()).not.toContain("Δεν ξέρουμε αν καταγράφηκαν"));
    await waitFor(() => expect(rowText()).toContain("καταγράφηκαν 15′ σήμερα"));
    expect(within(rowOfFinalDraft()).queryByRole("button", { name: /^Δοκιμή ξανά/ }), "the notice is gone").toBeNull();

    await userEvent.click(quickButton(15));
    await waitFor(() => expect(seen.quickTime).toHaveLength(3));
    const third = seen.quickTime[2]!;
    expect(keyText(third), "a new press sends a new key").toMatch(KEY_FORMAT);
    expect(keyText(third)).not.toBe(keyText(first));
    expect(third.body).toEqual({ minutes: 15 });
    await waitFor(() => expect(rowText()).toContain("καταγράφηκαν 30′ σήμερα"));

    expect(seen.quickTime, "exactly 3 requests, none of them without a press").toHaveLength(3);
    expect(screen.queryAllByRole("alert").map((alert) => norm(alert.textContent)).join(" ")).not.toContain("Δεν καταγράφηκαν");
  });
});
