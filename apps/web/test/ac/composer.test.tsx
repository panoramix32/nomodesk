// Wave 2 acceptance, logging an entry (composer on the matter page and on Σήμερα, matter picker, files, links, edit and
// delete of entries). Component level: each screen is rendered by its route path inside the signed-in layout, with the
// demo seed and the wave 2 writes served by MSW (demo-api-w2.ts). The browser clock is pinned to 2031; every date that
// matters comes from the API's business date, 14/12/2026.
import { screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EVENTS, TODAY } from "../fixtures/demo-data";
import { ids, matterByCode } from "../fixtures/demo-api";
import { installDemoApiW2 } from "../fixtures/demo-api-w2";
import { before, heading, literal, main, markers, matterCodes, norm, regionOf, smallestElementWith, within } from "../fixtures/dom";
import { renderRouteW2 } from "../fixtures/route-w2";
import { openDialog, stepButton, toastText, usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const FINAL_DRAFT = "Τελικό σχέδιο σύμβασης εκτελούντος — εργαστήριο αναλύσεων";
const NOTE = "Τηλ. με τον πληρεξούσιο, ζητούν παράταση έως 20/12.";
const prefix = (text: string, length = 30): string => text.slice(0, length);

const noteField = () => screen.findByRole("textbox", { name: "Κείμενο εγγραφής" });
const saveButton = () => screen.getByRole("button", { name: "Καταχώριση στο χρονολόγιο" });

async function openMatterPage(code: string, options: Parameters<typeof installDemoApiW2>[0] = {}) {
  const api = installDemoApiW2(options);
  const matter = matterByCode(code);
  const rendered = await renderRouteW2(`/matters/${ids.matter(matter.id)}`);
  expect(rendered.found, "a page exists at /matters/<id>").toBe(true);
  await screen.findByRole("heading", { level: 1, name: matter.title });
  return { api, matter, rendered: rendered as Extract<Awaited<ReturnType<typeof renderRouteW2>>, { found: true }> };
}

async function openMatterComposer() {
  await userEvent.click(await screen.findByRole("button", { name: /^Τι έγινε στον φάκελο;/ }));
  return noteField();
}

async function openToday(options: Parameters<typeof installDemoApiW2>[0] = {}, url = "/today") {
  const api = installDemoApiW2(options);
  const rendered = await renderRouteW2(url);
  expect(rendered.found, "a page exists at /today").toBe(true);
  await screen.findByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ });
  return { api, rendered: rendered as Extract<Awaited<ReturnType<typeof renderRouteW2>>, { found: true }> };
}

const pickerOptions = (): HTMLElement[] =>
  within(screen.getByRole("listbox", { name: "Φάκελοι" })).getAllByRole("option");
const pickerCodes = (): string[] => pickerOptions().map((option) => matterCodes(option)[0] as string);

/** The timeline entry that holds `text`: the largest element around it that holds no other entry of the matter. */
const entryWith = (text: string): HTMLElement => {
  const found = smallestElementWith(main(), [prefix(text)]);
  expect(found, `a timeline entry with "${prefix(text)}"`).not.toBeNull();
  const others = EVENTS.filter((e) => e.m === "m1" && !e.note.startsWith(prefix(text))).map((e) => norm(prefix(e.note)));
  let entry = found as HTMLElement;
  for (let parent = entry.parentElement; parent && parent !== main(); parent = parent.parentElement) {
    if (others.some((other) => norm(parent.textContent).includes(other))) break;
    entry = parent;
  }
  return entry;
};

describe("composer on the matter page", () => {
  usePinnedBrowserClock();

  it("AC-TL-1: MT logs a call from 10:15 to 10:30 on Φ-2026/041 and the entry is first, highlighted, dated by the API's business date, with her name, the kind and 15′, and a toast names the matter", async () => {
    const { api } = await openMatterPage("Φ-2026/041");
    const note = await openMatterComposer();
    await userEvent.type(note, NOTE);
    await userEvent.type(screen.getByRole("textbox", { name: "Από" }), "10:15");
    await userEvent.type(screen.getByRole("textbox", { name: "Έως" }), "10:30");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Είδος" }), "Τηλεφωνική επικοινωνία");
    expect(screen.getByRole("checkbox", { name: "Χρεώσιμο" })).toBeChecked();
    await userEvent.click(saveButton());

    await waitFor(() => expect(api.count("POST", new RegExp("/events$"))).toBe(1));
    expect(api.bodies("POST", new RegExp("/events$"))[0]).toMatchObject({
      occurredOn: TODAY,
      startTime: "10:15",
      endTime: "10:30",
      kind: "call",
      billable: true,
      note: NOTE,
    });
    await waitFor(() => expect(toastText()).toContain("Καταχωρίστηκε στο χρονολόγιο του Φ-2026/041"));

    const entry = await waitFor(() => entryWith(NOTE));
    const text = norm(entry.textContent);
    for (const part of ["14/12", "10:15–10:30", "15′", "Μαρία Θεοδωρίδου", "Τηλεφωνική επικοινωνία"]) expect(text, part).toContain(part);

    // First in the timeline, and marked apart from the entry that was first before.
    const older = entryWith((EVENTS.find((e) => e.id === "e6") as { note: string }).note);
    expect(before(entry, older), "the new entry comes before the one that was newest").toBe(true);
    const own = markers(entry);
    const other = markers(older);
    expect([...own].some((marker) => !other.has(marker)), "the new entry is highlighted").toBe(true);
  });

  it("AC-TL-3: Ctrl+Enter, pressed twice at once, and ⌘+Enter in the note field each save the entry exactly once", async () => {
    const { api } = await openMatterPage("Φ-2026/041");
    const note = await openMatterComposer();
    await userEvent.type(note, NOTE);
    fireEvent.keyDown(note, { key: "Enter", code: "Enter", ctrlKey: true });
    fireEvent.keyDown(note, { key: "Enter", code: "Enter", ctrlKey: true });

    await waitFor(() => expect(toastText()).toContain("Καταχωρίστηκε στο χρονολόγιο του Φ-2026/041"));
    expect(api.count("POST", new RegExp("/events$"))).toBe(1);

    const second = await openMatterComposer();
    await userEvent.type(second, "Δεύτερη σημείωση του ίδιου φακέλου.");
    await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
    await waitFor(() => expect(api.count("POST", new RegExp("/events$"))).toBe(2));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Κείμενο εγγραφής" })).toBeNull());
    expect(api.count("POST", new RegExp("/events$"))).toBe(2);
  });

  it("AC-LINK-1: an entry saved with a pasted Dropbox link shows a link with the link icon that opens in a new tab with rel noopener noreferrer, and the request carries the link without a kind", async () => {
    const { api } = await openMatterPage("Φ-2026/041");
    const url = "https://www.dropbox.com/s/abc/ektesi.pdf";
    const note = await openMatterComposer();
    await userEvent.type(note, "Στάλθηκε η έκθεση στον πελάτη.");
    await userEvent.type(screen.getByRole("textbox", { name: "Σύνδεσμος Dropbox" }), url);
    await userEvent.click(saveButton());

    await waitFor(() => expect(api.count("POST", new RegExp("/events$"))).toBe(1));
    const body = api.bodies("POST", new RegExp("/events$"))[0] as { links?: ({ url: string } | string)[] };
    expect((body.links ?? []).map((link) => (typeof link === "string" ? link : link.url))).toEqual([url]);

    const entry = await waitFor(() => entryWith("Στάλθηκε η έκθεση στον πελάτη."));
    const link = await waitFor(() => {
      const found = within(entry).getAllByRole("link").find((a) => a.getAttribute("href") === url);
      expect(found, "the entry shows the link").toBeDefined();
      return found as HTMLElement;
    });
    expect(link).toHaveAttribute("target", "_blank");
    const rel = (link.getAttribute("rel") ?? "").split(/\s+/);
    expect(rel).toContain("noopener");
    expect(rel).toContain("noreferrer");
    expect(link.querySelector("svg"), "the link carries the link icon").not.toBeNull();
  });

  it("AC-FILE-9: when the upload fails the entry is in the timeline with 'Το αρχείο δεν ανέβηκε' and an 'Επανάληψη' button, and the button attaches the file once the fault is gone", async () => {
    const { api } = await openMatterPage("Φ-2026/041");
    api.uploadFails = true;
    const note = await openMatterComposer();
    await userEvent.type(note, "Σημείωμα με συνημμένο έγγραφο.");
    const file = new File(["%PDF-1.4 test document"], "Έκθεση επίδοσης.pdf", { type: "application/pdf" });
    await userEvent.upload(screen.getByLabelText(/Επισύναψη αρχείου/), file);
    await userEvent.click(saveButton());

    const failure = await screen.findByText("Το αρχείο δεν ανέβηκε");
    const entry = smallestElementWith(main(), ["Σημείωμα με συνημμένο έγγραφο.", "Το αρχείο δεν ανέβηκε"]) as HTMLElement;
    expect(entry, "the failure is shown on the entry, not only in a toast").not.toBeNull();
    expect(entry.contains(failure)).toBe(true);
    expect(api.count("POST", new RegExp("/events$"))).toBe(1);
    const retry = within(entry).getByRole("button", { name: "Επανάληψη" });

    api.uploadFails = false;
    await userEvent.click(retry);
    await waitFor(() => expect(screen.queryByText("Το αρχείο δεν ανέβηκε")).toBeNull());
    await waitFor(() => expect(norm(entryWith("Σημείωμα με συνημμένο έγγραφο.").textContent)).toContain("Έκθεση επίδοσης.pdf"));
    expect(api.count("POST", new RegExp("/events$"))).toBe(1);
  });
});

describe("changing and removing an entry", () => {
  usePinnedBrowserClock();

  const MT_ENTRY = EVENTS.find((e) => e.id === "e6") as (typeof EVENTS)[number];
  const NP_ENTRY = EVENTS.find((e) => e.id === "e5") as (typeof EVENTS)[number];
  function controls(entry: HTMLElement) {
    const edit = within(entry).queryAllByRole("button", { name: (name) => name.startsWith("Επεξεργασία") });
    const remove = within(entry).queryAllByRole("button", { name: (name) => name.startsWith("Διαγραφή") });
    return { edit, remove };
  }

  it("AC-TL-11: MT edits the note of her entry and the timeline shows the new text, both entries offer her edit and delete, and TL is offered neither on either", async () => {
    const first = await openMatterPage("Φ-2026/041");
    await waitFor(() => expect(smallestElementWith(main(), [prefix(MT_ENTRY.note)])).not.toBeNull());
    for (const entry of [MT_ENTRY, NP_ENTRY]) {
      const found = controls(entryWith(entry.note));
      expect(found.edit, `edit control on the entry of ${entry.by}`).toHaveLength(1);
      expect(found.remove, `delete control on the entry of ${entry.by}`).toHaveLength(1);
    }

    await userEvent.click(controls(entryWith(MT_ENTRY.note)).edit[0] as HTMLElement);
    const field = await noteField();
    await userEvent.clear(field);
    await userEvent.type(field, "Διορθωμένο σημείωμα της τηλεφωνικής επικοινωνίας.");
    await userEvent.click(screen.getByRole("button", { name: "Αποθήκευση" }));
    expect(await screen.findByText(/Διορθωμένο σημείωμα της τηλεφωνικής επικοινωνίας\./)).toBeInTheDocument();
    expect(first.api.bodies("PATCH", new RegExp("^/events/"))[0]).toMatchObject({ note: "Διορθωμένο σημείωμα της τηλεφωνικής επικοινωνίας." });

    // The same timeline seen by TL, who is not an administrator and wrote neither entry.
    first.rendered.unmount();
    first.api.setUser("TL");
    const matter = matterByCode("Φ-2026/041");
    const second = await renderRouteW2(`/matters/${ids.matter(matter.id)}`);
    expect(second.found).toBe(true);
    await screen.findByRole("heading", { level: 1, name: matter.title });
    await waitFor(() => expect(smallestElementWith(main(), [prefix(NP_ENTRY.note)])).not.toBeNull());
    for (const text of ["Διορθωμένο σημείωμα της τηλεφωνικής επικοινωνίας.", NP_ENTRY.note]) {
      const found = controls(entryWith(text));
      expect(found.edit).toHaveLength(0);
      expect(found.remove).toHaveLength(0);
    }
  });

  it("AC-TL-12: deleting an entry with a file asks first and names what goes, cancelling changes nothing and confirming removes the entry and its file", async () => {
    const { api } = await openMatterPage("Φ-2026/041");
    const entryRow = EVENTS.find((e) => e.id === "e2") as (typeof EVENTS)[number];
    const fileName = (entryRow.files[0] as string) ?? "";
    await waitFor(() => expect(smallestElementWith(main(), [prefix(entryRow.note)])).not.toBeNull());
    expect(norm(entryWith(entryRow.note).textContent)).toContain(fileName);

    // Cancel: the dialog names the entry and its file, nothing is sent, the entry stays.
    await userEvent.click(within(entryWith(entryRow.note)).getByRole("button", { name: (name) => name.startsWith("Διαγραφή") }));
    const dialog = await screen.findByRole("dialog");
    expect(norm(dialog.textContent)).toContain(fileName);
    expect(norm(dialog.textContent)).toContain(prefix(entryRow.note));
    await userEvent.click(within(dialog).getByRole("button", { name: "Άκυρο" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.count("DELETE", new RegExp("^/events/"))).toBe(0);
    expect(norm(entryWith(entryRow.note).textContent)).toContain(fileName);

    // Confirm: the entry and its file are gone.
    await userEvent.click(within(entryWith(entryRow.note)).getByRole("button", { name: (name) => name.startsWith("Διαγραφή") }));
    await userEvent.click(within(openDialog()).getByRole("button", { name: "Διαγραφή" }));
    await waitFor(() => expect(api.count("DELETE", new RegExp("^/events/"))).toBe(1));
    await waitFor(() => expect(smallestElementWith(main(), [prefix(entryRow.note)])).toBeNull());
    expect(norm(main().textContent)).not.toContain(fileName);
  });
});

describe("composer on Σήμερα", () => {
  usePinnedBrowserClock();

  it("AC-TL-5: 'Τι έγινε σήμερα;' opens the matter picker with the overdue and due-today matters first, typing 'ραφαηλ' keeps Φ-2026/033 and Φ-2026/062, and ArrowDown then Enter opens the composer for Φ-2026/062 with focus in the note", async () => {
    await openToday();
    await userEvent.click(screen.getByRole("button", { name: /^Τι έγινε σήμερα;/ }));
    const picker = await screen.findByRole("combobox", { name: /Σε ποιον φάκελο/ });
    expect(picker).toHaveFocus();

    expect(pickerCodes().slice(0, 8)).toEqual([
      "Φ-2026/041",
      "Φ-2026/049",
      "Φ-2026/033",
      "Φ-2026/038",
      "Φ-2026/051",
      "Φ-2026/057",
      "Φ-2026/062",
      "Φ-2026/064",
    ]);
    expect(picker.getAttribute("aria-activedescendant")).toBe(pickerOptions()[0]?.id);

    await userEvent.type(picker, "ραφαηλ");
    await waitFor(() => expect(pickerCodes()).toEqual(["Φ-2026/033", "Φ-2026/062"]));
    expect(picker.getAttribute("aria-activedescendant")).toBe(pickerOptions()[0]?.id);

    await userEvent.keyboard("{ArrowDown}{Enter}");
    const note = await noteField();
    await waitFor(() => expect(note).toHaveFocus());
    expect(norm(main().textContent)).toContain("Φ-2026/062");
    expect(screen.queryByRole("combobox", { name: /Σε ποιον φάκελο/ })).toBeNull();
  });

  it("AC-TL-6: the pen button on a step opens the composer on its matter with 'mark the step done' ticked, and saving completes the step and puts the entry first in 'Καταγράφηκαν σήμερα'", async () => {
    const { api } = await openToday();
    await userEvent.click(stepButton("Γράψτε τι έγινε", FINAL_DRAFT));

    const mark = await screen.findByRole("checkbox", { name: `Σήμανση του βήματος «${FINAL_DRAFT}» ως ολοκληρωμένου` });
    expect(mark).toBeChecked();
    expect(norm(main().textContent)).toContain("Φ-2026/051");
    await userEvent.type(await noteField(), "Στάλθηκε το τελικό σχέδιο στον πελάτη.");
    await userEvent.click(saveButton());

    await waitFor(() => expect(api.count("POST", new RegExp("/events$"))).toBe(1));
    expect(api.bodies("POST", new RegExp("/events$"))[0]).toMatchObject({ completeActionId: ids.action("a16") });
    await waitFor(() => expect(screen.queryAllByRole("checkbox", { name: literal(FINAL_DRAFT) })).toHaveLength(0));
    await screen.findByRole("heading", { name: /^Σήμερα\s*5$/ });

    const panel = regionOf(heading("Καταγράφηκαν σήμερα"));
    await waitFor(() => {
      const entries = within(panel).getAllByRole("listitem");
      expect(norm(entries[0]?.textContent)).toContain("Στάλθηκε το τελικό σχέδιο στον πελάτη.");
      expect(norm(entries[0]?.textContent)).toContain("Φ-2026/051");
    });
  });

  it("AC-TL-7: the header link 'Νέα εγγραφή' leads to Σήμερα with the matter picker open and focused, and there is no 'Σε ποιον φάκελο;' page", async () => {
    installDemoApiW2();
    const register = await renderRouteW2("/register");
    expect(register.found, "a page exists at /register").toBe(true);
    const links = await screen.findAllByRole("link", { name: "Νέα εγγραφή" });
    expect(links[0]).toHaveAttribute("href", "/today?log=1");
    (register as Extract<typeof register, { found: true }>).unmount();

    const today = await renderRouteW2("/today?log=1");
    expect(today.found).toBe(true);
    const picker = await screen.findByRole("combobox", { name: /Σε ποιον φάκελο/ });
    expect(picker).toHaveFocus();
    expect(pickerOptions().length).toBeGreaterThan(0);
    expect(screen.queryByRole("heading", { name: "Σε ποιον φάκελο;" })).toBeNull();
  });
});
