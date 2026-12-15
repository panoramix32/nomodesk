// Wave 2 acceptance, the lookup palette ("/" and ⌘K, the header button, results, empty and no-result states, keyboard
// model). Component level: pages are rendered by their route path inside the signed-in layout with the demo seed and the
// wave 2 reads served by MSW. The browser clock is pinned to 2031: the palette takes the date from the API.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ACTIONS } from "../fixtures/demo-data";
import { clientByShort } from "../fixtures/demo-api";
import { installDemoApiW2 } from "../fixtures/demo-api-w2";
import { before, main, matterCodes, norm, within } from "../fixtures/dom";
import { nav, renderRouteW2 } from "../fixtures/route-w2";
import { activeElement, isInert, stepButton, usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const FINAL_DRAFT = "Τελικό σχέδιο σύμβασης εκτελούντος — εργαστήριο αναλύσεων";
const CODE = /Φ-\d{4}\/\d{3}/;

async function openPage(url: string) {
  const api = installDemoApiW2();
  const rendered = await renderRouteW2(url);
  expect(rendered.found, `a page exists at ${url.split("?")[0]}`).toBe(true);
  if (url.startsWith("/today")) await screen.findByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ });
  else await screen.findByRole("heading", { level: 1, name: "Φάκελοι" });
  return { api, rendered: rendered as Extract<Awaited<ReturnType<typeof renderRouteW2>>, { found: true }> };
}

const headerButton = (): HTMLElement => screen.getAllByRole("button", { name: /Πελάτης ή φάκελος/ })[0] as HTMLElement;
const lookupDialog = () => screen.findByRole("dialog");
const dialogInput = (dialog: HTMLElement) => within(dialog).getByRole("combobox");
const optionsOf = (dialog: HTMLElement): HTMLElement[] => within(dialog).getAllByRole("option");
const isNewOption = (option: HTMLElement): boolean => /^Νέος (πελάτης|φάκελος)/.test(norm(option.textContent));
const isMatterOption = (option: HTMLElement): boolean => CODE.test(option.textContent ?? "");
const clientOptions = (dialog: HTMLElement) => optionsOf(dialog).filter((o) => !isMatterOption(o) && !isNewOption(o));
const matterOptions = (dialog: HTMLElement) => optionsOf(dialog).filter(isMatterOption);

/** The Σήμερα composer, opened with the pen button of a step, so that a text field has the focus. */
async function openTodayComposer(): Promise<HTMLElement> {
  await userEvent.click(stepButton("Γράψτε τι έγινε", FINAL_DRAFT));
  const note = await screen.findByRole("textbox", { name: "Κείμενο εγγραφής" });
  await waitFor(() => expect(note).toHaveFocus());
  return note;
}

describe("lookup: opening it", () => {
  usePinnedBrowserClock();

  it("AC-LOOKUP-1: '/' opens the lookup with focus in its input when focus is on the page, and types a slash in the composer's note field without opening anything", async () => {
    const first = await openPage("/today");
    activeElement().blur();
    await userEvent.keyboard("/");
    const dialog = await lookupDialog();
    expect(dialogInput(dialog)).toHaveFocus();
    first.rendered.unmount();

    await openPage("/today");
    const note = await openTodayComposer();
    await userEvent.keyboard("/");
    expect(note).toHaveValue("/");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("AC-LOOKUP-2: Ctrl+K and ⌘K, matched on the physical K key whatever letter the layout gives, open the lookup from inside a text field", async () => {
    await openPage("/today");
    const note = await openTodayComposer();
    for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
      fireEvent.keyDown(note, { key: "κ", code: "KeyK", ...modifier });
      const dialog = await lookupDialog();
      expect(dialogInput(dialog)).toHaveFocus();
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
  });

  it("AC-LOOKUP-3: the header button 'Πελάτης ή φάκελος' opens the same lookup on a signed-in page", async () => {
    await openPage("/register");
    await userEvent.click(headerButton());
    const dialog = await lookupDialog();
    expect(dialogInput(dialog)).toHaveFocus();
    expect(within(dialog).getByRole("listbox")).toBeInTheDocument();
  });
});

describe("lookup: results", () => {
  usePinnedBrowserClock();

  it("AC-LOOKUP-4: with an empty query it lists the recent clients ΒΟΡΤΥΠ, Ραφαηλίδης, Κουτσογιάννη and Τεχνοδομή, then the matters with steps today Φ-2026/041, 049, 033 and 038", async () => {
    await openPage("/today");
    await userEvent.click(headerButton());
    const dialog = await lookupDialog();
    await waitFor(() => expect(matterOptions(dialog).length).toBeGreaterThan(0));

    const clients = clientOptions(dialog);
    expect(clients).toHaveLength(4);
    ["ΒΟΡΤΥΠ", "Ραφαηλίδης", "Κουτσογιάννη", "Τεχνοδομή"].forEach((short, index) => {
      expect(norm(clients[index]?.textContent), `recent client ${index + 1}`).toContain(clientByShort(short).name);
    });
    expect(matterOptions(dialog).map((o) => matterCodes(o)[0])).toEqual(["Φ-2026/041", "Φ-2026/049", "Φ-2026/033", "Φ-2026/038"]);

    const recent = within(dialog).getByText("Πρόσφατοι πελάτες");
    const withSteps = within(dialog).getByText("Φάκελοι με βήματα σήμερα");
    expect(before(recent, clients[0] as HTMLElement)).toBe(true);
    expect(before(clients[3] as HTMLElement, withSteps)).toBe(true);
    expect(before(withSteps, matterOptions(dialog)[0] as HTMLElement)).toBe(true);
  });

  it("AC-LOOKUP-5: typing 'βορ' puts the client ΒΟΡΤΥΠ first with '2 ενεργοί · 2 αρχειοθετημένοι' as the active option, and its matters follow with codes and next steps", async () => {
    await openPage("/today");
    await userEvent.click(headerButton());
    const dialog = await lookupDialog();
    const input = dialogInput(dialog);
    await userEvent.type(input, "βορ");

    const vortyp = clientByShort("ΒΟΡΤΥΠ");
    await waitFor(() => expect(norm(optionsOf(dialog)[0]?.textContent)).toContain(vortyp.name));
    const first = optionsOf(dialog)[0] as HTMLElement;
    expect(norm(first.textContent)).toContain("2 ενεργοί · 2 αρχειοθετημένοι");
    expect(first).toHaveAttribute("aria-selected", "true");
    expect(input.getAttribute("aria-activedescendant")).toBe(first.id);

    const matters = matterOptions(dialog);
    for (const [code, stepId] of [["Φ-2026/041", "a4"], ["Φ-2026/057", "a5"]] as const) {
      const option = matters.find((o) => norm(o.textContent).includes(code));
      expect(option, `the matter ${code} is listed`).toBeDefined();
      expect(before(first, option as HTMLElement)).toBe(true);
      expect(norm(option?.textContent)).toContain((ACTIONS.find((a) => a.id === stepId) as { t: string }).t);
    }
  });

  it("AC-LOOKUP-6: a query with no result, 'Ζερβός', says 'Δεν βρέθηκε', offers 'Νέος πελάτης «Ζερβός»' and 'Νέος φάκελος', and choosing the first opens Νέος πελάτης with the name filled in", async () => {
    const { rendered } = await openPage("/today");
    await userEvent.click(headerButton());
    const dialog = await lookupDialog();
    await userEvent.type(dialogInput(dialog), "Ζερβός");

    await waitFor(() => expect(norm(dialog.textContent)).toContain("Δεν βρέθηκε"));
    await waitFor(() => expect(optionsOf(dialog)).toHaveLength(2));
    const [create, matter] = optionsOf(dialog) as [HTMLElement, HTMLElement];
    expect(norm(create.textContent)).toContain("Νέος πελάτης «Ζερβός»");
    expect(norm(matter.textContent)).toContain("Νέος φάκελος");

    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(nav.history.length).toBeGreaterThan(0));
    const target = new URL(nav.history.at(-1) as string, "http://web.test");
    expect(target.pathname).toBe("/clients/new");
    expect(target.searchParams.get("name")).toBe("Ζερβός");

    rendered.unmount();
    const opened = await renderRouteW2(`${target.pathname}${target.search}`);
    expect(opened.found, "a page exists at /clients/new").toBe(true);
    expect(await screen.findByRole("textbox", { name: /^Ονοματεπώνυμο ή επωνυμία/ })).toHaveValue("Ζερβός");
  });
});

describe("lookup: keyboard model", () => {
  usePinnedBrowserClock();

  it("AC-LOOKUP-7: opened from the header button the lookup is a modal dialog over an inert page, the combobox's active option follows ArrowDown, End and Home, Tab stays inside, and Escape returns focus to the button", async () => {
    await openPage("/today");
    const trigger = headerButton();
    await userEvent.click(trigger);
    const dialog = await lookupDialog();
    await waitFor(() => expect(optionsOf(dialog).length).toBeGreaterThan(4));

    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(isInert(main()), "the rest of the app is inert").toBe(true);
    expect(isInert(dialog)).toBe(false);

    const input = dialogInput(dialog);
    expect(input).toHaveFocus();
    const options = optionsOf(dialog);
    expect(input.getAttribute("aria-activedescendant")).toBe(options[0]?.id);
    await userEvent.keyboard("{ArrowDown}");
    expect(input.getAttribute("aria-activedescendant")).toBe(options[1]?.id);
    await userEvent.keyboard("{End}");
    expect(input.getAttribute("aria-activedescendant")).toBe(options.at(-1)?.id);
    await userEvent.keyboard("{Home}");
    expect(input.getAttribute("aria-activedescendant")).toBe(options[0]?.id);

    await userEvent.tab();
    expect(dialog.contains(document.activeElement), "Tab keeps focus in the dialog").toBe(true);
    await userEvent.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(trigger);
    expect(isInert(main())).toBe(false);
  });
});
