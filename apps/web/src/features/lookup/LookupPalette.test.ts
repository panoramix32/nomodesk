// Builder tests of the palette's requests and keys: how many lookups it sends, what it does with an answer that arrives
// late, Enter while the answer is on its way, a composition, and the guard for unsaved changes.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API, ids } from "../../../test/fixtures/demo-api";
import { clientByShort } from "../../../test/fixtures/demo-api";
import { installDemoApiW2 } from "../../../test/fixtures/demo-api-w2";
import { within } from "../../../test/fixtures/dom";
import { nav, renderRouteW2 } from "../../../test/fixtures/route-w2";
import { isInert } from "../../../test/fixtures/w2-dom";
import { server } from "../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

/** Records the `q` of every lookup request and lets the demo handler answer it. */
function watchLookups(): string[] {
  const asked: string[] = [];
  server.use(
    http.get(`${API}/lookup`, ({ request }) => {
      asked.push(new URL(request.url).searchParams.get("q") ?? "");
    }),
  );
  return asked;
}

async function openToday() {
  installDemoApiW2();
  const asked = watchLookups();
  const rendered = await renderRouteW2("/today");
  expect(rendered.found).toBe(true);
  await screen.findByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ });
  return { asked };
}

const trigger = () => screen.getAllByRole("button", { name: /Πελάτης ή φάκελος/ })[0] as HTMLElement;

async function openPalette(): Promise<HTMLElement> {
  await userEvent.click(trigger());
  const dialog = await screen.findByRole("dialog");
  await waitFor(() => expect(within(dialog).getAllByRole("option").length).toBeGreaterThan(2));
  return dialog;
}

describe("the requests of the palette", () => {
  it("sends nothing while it is closed and the recent mode once when it opens", async () => {
    const { asked } = await openToday();
    expect(asked).toEqual([]);
    await openPalette();
    expect(asked).toEqual([""]);
  });

  it("sends no search per keystroke: one request for the string typed, after the pause", async () => {
    const { asked } = await openToday();
    const dialog = await openPalette();
    await userEvent.type(within(dialog).getByRole("combobox"), "βορτ");
    expect(asked).toEqual([""]);
    await waitFor(() => expect(asked).toContain("βορτ"));
    expect(asked).toEqual(["", "βορτ"]);
  });

  it("never sends the same string twice in a row, and none of the control characters it was given", async () => {
    const { asked } = await openToday();
    const dialog = await openPalette();
    const input = within(dialog).getByRole("combobox");
    fireEvent.change(input, { target: { value: "ab\tcd\n" } });
    expect(input).toHaveValue("abcd");
    await waitFor(() => expect(asked).toContain("abcd"));
    fireEvent.change(input, { target: { value: "abcd " } });
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(asked).toEqual(["", "abcd"]);
  });

  it("shows only the answer for the text typed now and aborts the request nobody waits for", async () => {
    installDemoApiW2();
    let aborted = false;
    const asked: string[] = [];
    server.use(
      http.get(`${API}/lookup`, async ({ request }) => {
        const q = new URL(request.url).searchParams.get("q") ?? "";
        asked.push(q);
        if (q !== "β") return undefined;
        request.signal.addEventListener("abort", () => {
          aborted = true;
        });
        await delay(1500);
        return HttpResponse.json({
          businessDate: "2026-12-15",
          mode: "search",
          clients: [{ id: ids.client("c1"), name: "LATE ANSWER", shortName: null, city: null, activeMatterCount: 0, archivedMatterCount: 0 }],
          matters: [],
        });
      }),
    );
    await renderRouteW2("/today");
    await screen.findByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ });
    const dialog = await openPalette();
    const input = within(dialog).getByRole("combobox");
    await userEvent.type(input, "β");
    await waitFor(() => expect(asked).toContain("β"));
    await userEvent.type(input, "ορ");
    await waitFor(() => expect(within(dialog).getAllByRole("option")[0]?.textContent).toContain(clientByShort("ΒΟΡΤΥΠ").name));
    await waitFor(() => expect(aborted).toBe(true));
    expect(dialog.textContent).not.toContain("LATE ANSWER");
  });

  it("keeps the earlier list in view, marked busy and out of reach, while the answer to the new text is on its way", async () => {
    installDemoApiW2();
    server.use(
      http.get(`${API}/lookup`, async ({ request }) => {
        if (new URL(request.url).searchParams.get("q") !== "ζ") return undefined;
        await delay(800);
        return HttpResponse.json({ businessDate: "2026-12-15", mode: "search", clients: [], matters: [] });
      }),
    );
    await renderRouteW2("/today");
    await screen.findByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ });
    const dialog = await openPalette();
    const earlierName = clientByShort("ΒΟΡΤΥΠ").name;
    await userEvent.type(within(dialog).getByRole("combobox"), "ζ{Enter}");
    const list = within(dialog).getByRole("listbox");
    await waitFor(() => expect(list).toHaveAttribute("aria-busy", "true"));
    expect(list.textContent).toContain(earlierName);
    const options = within(dialog).getAllByRole("option");
    expect(options.every((option) => !(option.textContent ?? "").includes(earlierName))).toBe(true);
    expect(nav.history).toEqual([]);
    await waitFor(() => expect(list).toHaveAttribute("aria-busy", "false"));
    expect(list.textContent).not.toContain(earlierName);
  });

  it("makes Enter wait for the answer to the text typed and then opens its first row, with one search", async () => {
    const { asked } = await openToday();
    const dialog = await openPalette();
    await userEvent.type(within(dialog).getByRole("combobox"), "βορ{Enter}");
    await waitFor(() => expect(nav.history.at(-1)).toBe(`/clients/${ids.client(clientByShort("ΒΟΡΤΥΠ").id)}`));
    expect(asked).toEqual(["", "βορ"]);
  });

  it("does not take a key of a composition for Enter", async () => {
    const { asked } = await openToday();
    const dialog = await openPalette();
    const input = within(dialog).getByRole("combobox");
    fireEvent.change(input, { target: { value: "βορ" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    expect(nav.history).toEqual([]);
    expect(asked).toEqual([""]);
  });

  it("starts again from the recent mode each time it opens", async () => {
    const { asked } = await openToday();
    await openPalette();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await openPalette();
    expect(asked).toEqual(["", ""]);
  });
});

describe("opening a result", () => {
  it("clicks a real link, so a guard for unsaved changes can hold the navigation back", async () => {
    await openToday();
    const guarded: string[] = [];
    const guard = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      guarded.push((event.target as Element).closest("a")?.getAttribute("href") ?? "");
    };
    const dialog = await openPalette();
    document.addEventListener("click", guard, true);
    try {
      await userEvent.keyboard("{Enter}");
      expect(guarded).toHaveLength(1);
      expect(guarded[0]).toMatch(/^\/clients\//);
      expect(nav.history).toEqual([]);
      expect(screen.getByRole("dialog")).toBe(dialog);
    } finally {
      document.removeEventListener("click", guard, true);
    }
  });

  it("opens the row that was clicked with the router and closes", async () => {
    await openToday();
    const dialog = await openPalette();
    await userEvent.click(within(dialog).getAllByRole("option")[1] as HTMLElement);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(nav.history).toHaveLength(1);
  });
});

describe("the palette and a dialog that is open", () => {
  it("opens over the dialog with the chord, closes alone on Escape and leaves the dialog usable", async () => {
    installDemoApiW2();
    const id = ids.client("c8");
    await renderRouteW2(`/clients/${id}`);
    await userEvent.click(await screen.findByRole("button", { name: "Επεξεργασία στοιχείων" }));
    const edit = await screen.findByRole("dialog", { name: "Επεξεργασία στοιχείων" });

    await userEvent.keyboard("/");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "k", code: "KeyK", ctrlKey: true });
    const palette = await screen.findByRole("dialog", { name: "Αναζήτηση πελάτη ή φακέλου" });
    expect(within(palette).getByRole("combobox")).toHaveFocus();
    expect(isInert(edit)).toBe(true);
    expect(isInert(palette)).toBe(false);

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Αναζήτηση πελάτη ή φακέλου" })).toBeNull());
    expect(screen.getByRole("dialog", { name: "Επεξεργασία στοιχείων" })).toBe(edit);
    expect(isInert(edit)).toBe(false);
    expect(edit.contains(document.activeElement)).toBe(true);
  });
});
