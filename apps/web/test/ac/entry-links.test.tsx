// Wave 3 acceptance, the entry edit form of the matter timeline (links, single-file removal) and the owner select of the
// composer's next step. Component level: the matter page of Φ-2026/033 is rendered by its route path inside the signed-in
// layout, with the demo seed and the writes of waves 2 and 3 served by MSW (fixtures/demo-api-w3-office.ts, which keeps the
// links and files of an entry across an edit and answers DELETE /attachments/:id). The entry of the criteria is seeded with
// `seedEntry`: written by MT today, with the link https://www.dropbox.com/s/abc/ektesi.pdf (the links case) or with the files
// ektesi.pdf and apofasi.pdf (the files case). A builder who needs another word asks for the test to be changed.
//
// Vocabulary the screens must offer:
//   entry actions (existing): button "Επεξεργασία εγγραφής: <date> · <kind>"; the edit form is a `form` named "Επεξεργασία εγγραφής"
//     with the textbox "Κείμενο εγγραφής" and the buttons "Αποθήκευση" and "Άκυρο"
//   links in the edit form: each stored link with a button whose name starts with "Αφαίρεση συνδέσμου"; the textbox "Σύνδεσμος
//     Dropbox" (the last one with this name is the empty one) for a new link, with or without a button that starts with
//     "Προσθήκη συνδέσμου"; Save sends the whole ordered list as `links`, and only when the list changed
//   files in the edit form: each stored file with a button whose name starts with "Αφαίρεση αρχείου" and holds the file name
//     ("Αφαίρεση αρχείου: ektesi.pdf"); it opens a `dialog` that names the file, with a confirm button that starts with
//     "Αφαίρεση" or "Διαγραφή" and the cancel button "Άκυρο"; a failed removal leaves the file listed, shows an `alert` in Greek and
//     a button that starts with "Δοκιμάστε ξανά", "Δοκιμή ξανά" or "Επανάληψη"; pressing it sends the request again (it asks
//     again first, or not)
//   composer: the owner of the next step is the combobox "Υπεύθυνος" whose options read as full names
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EVENTS, USERS } from "../fixtures/demo-data";
import { API, ids, matterByCode } from "../fixtures/demo-api";
import { ENTRY_LINK, ENTRY_NOTE, installOfficeApi, type OfficeApi } from "../fixtures/demo-api-w3-office";
import { main, norm, smallestElementWith, within } from "../fixtures/dom";
import { renderRouteW3Office } from "../fixtures/route-w3-office";
import { GREEK_LETTERS, usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const CODE = "Φ-2026/033";
const EVENT_PATH = new RegExp("^/events/");
const NEW_LINK = "https://www.dropbox.com/s/def/apofasi.pdf";
const prefix = (text: string, length = 30): string => text.slice(0, length);

async function openMatterPage() {
  const matter = matterByCode(CODE);
  const rendered = await renderRouteW3Office(`/matters/${ids.matter(matter.id)}`);
  expect(rendered.found, "a page exists at /matters/<id>").toBe(true);
  await screen.findByRole("heading", { level: 1, name: matter.title });
}

/** The timeline entry that holds `text`: the largest element around it that holds no other entry of the matter. */
function entryWith(text: string): HTMLElement {
  const found = smallestElementWith(main(), [prefix(text)]);
  expect(found, `a timeline entry with "${prefix(text)}"`).not.toBeNull();
  const matter = matterByCode(CODE);
  const others = EVENTS.filter((e) => e.m === matter.id && !e.note.startsWith(prefix(text))).map((e) => norm(prefix(e.note)));
  let entry = found as HTMLElement;
  for (let parent = entry.parentElement; parent && parent !== main(); parent = parent.parentElement) {
    if (others.some((other) => norm(parent.textContent).includes(other))) break;
    entry = parent;
  }
  return entry;
}

const editButton = (entry: HTMLElement) => within(entry).queryAllByRole("button", { name: (name) => name.startsWith("Επεξεργασία") });

async function openEditForm(text: string): Promise<HTMLElement> {
  const entry = await waitFor(() => entryWith(text));
  await userEvent.click(editButton(entry)[0] as HTMLElement);
  return screen.findByRole("form", { name: /^Επεξεργασία εγγραφής/ });
}

const patches = (api: OfficeApi) => api.bodies("PATCH", EVENT_PATH) as Record<string, unknown>[];
const urlsOf = (body: Record<string, unknown> | undefined): string[] =>
  ((body?.links ?? []) as ({ url: string } | string)[]).map((link) => (typeof link === "string" ? link : link.url));

describe("entry edit: links", () => {
  usePinnedBrowserClock();

  it("AC-TL-13: MT replaces the link of her entry in the edit form and one PATCH carries only the new link, the timeline shows it opening in a new tab and no longer the old one, a note-only edit sends no links, and TL is offered no link control", async () => {
    const api = installOfficeApi();
    api.seedEntry({ files: false });
    await openMatterPage();
    const entry = await waitFor(() => entryWith(ENTRY_NOTE));
    expect(within(entry).getAllByRole("link").some((link) => link.getAttribute("href") === ENTRY_LINK)).toBe(true);

    const form = await openEditForm(ENTRY_NOTE);
    await userEvent.click(within(form).getByRole("button", { name: /^Αφαίρεση συνδέσμου/ }));
    const fields = within(form).getAllByRole("textbox", { name: "Σύνδεσμος Dropbox" });
    await userEvent.type(fields.at(-1) as HTMLElement, NEW_LINK);
    const add = within(form).queryByRole("button", { name: /^Προσθήκη συνδέσμου/ });
    if (add) await userEvent.click(add);
    await userEvent.click(within(form).getByRole("button", { name: "Αποθήκευση" }));

    await waitFor(() => expect(api.count("PATCH", EVENT_PATH)).toBe(1));
    expect(urlsOf(patches(api)[0])).toEqual([NEW_LINK]);
    await waitFor(() => expect(screen.queryByRole("form", { name: /^Επεξεργασία εγγραφής/ })).toBeNull());
    const shown = await waitFor(() => {
      const found = within(entryWith(ENTRY_NOTE)).getAllByRole("link").find((link) => link.getAttribute("href") === NEW_LINK);
      expect(found, "the entry shows the new link").toBeDefined();
      return found as HTMLElement;
    });
    expect(shown).toHaveAttribute("target", "_blank");
    expect((shown.getAttribute("rel") ?? "").split(/\s+/)).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
    expect(within(main()).queryAllByRole("link").filter((link) => link.getAttribute("href") === ENTRY_LINK)).toHaveLength(0);

    // An edit that changes only the note leaves the links out of the request.
    const second = await openEditForm(ENTRY_NOTE);
    const note = within(second).getByRole("textbox", { name: "Κείμενο εγγραφής" });
    await userEvent.clear(note);
    await userEvent.type(note, "Διορθωμένη σημείωση, οι σύνδεσμοι δεν αλλάζουν.");
    await userEvent.click(within(second).getByRole("button", { name: "Αποθήκευση" }));
    await waitFor(() => expect(api.count("PATCH", EVENT_PATH)).toBe(2));
    expect(Object.keys(patches(api)[1] as object)).not.toContain("links");

    // TL wrote neither the entry nor is an administrator: nothing to change links with.
    cleanup();
    api.setUser("TL");
    await openMatterPage();
    const seen = await waitFor(() => entryWith("Διορθωμένη σημείωση, οι σύνδεσμοι δεν αλλάζουν."));
    expect(editButton(seen)).toHaveLength(0);
    expect(within(seen).queryAllByRole("button", { name: /^Αφαίρεση/ })).toHaveLength(0);
    expect(within(seen).queryAllByRole("textbox", { name: "Σύνδεσμος Dropbox" })).toHaveLength(0);
  });
});

describe("entry edit: files", () => {
  usePinnedBrowserClock();

  it("AC-FILE-11: MT removes ektesi.pdf from her entry after a dialog that names it, cancelling sends nothing, a 500 leaves the file listed with an error and a retry, and TL is offered no remove control", async () => {
    const api = installOfficeApi();
    const { eventId, matterId } = api.seedEntry({ links: false });
    await openMatterPage();
    const timeline = (await (await fetch(`${API}/matters/${matterId}/events`)).json()) as {
      events: { id: string; attachments: { id: string; fileName: string }[] }[];
    };
    const ektesi = timeline.events.find((event) => event.id === eventId)?.attachments.find((file) => file.fileName === "ektesi.pdf");
    expect(ektesi, "the seeded entry holds ektesi.pdf").toBeDefined();

    const deletes = () => api.recorded.filter((request) => request.method === "DELETE" && request.path.startsWith("/attachments/"));
    const entryText = () => norm(entryWith(ENTRY_NOTE).textContent);
    await waitFor(() => expect(entryText()).toContain("apofasi.pdf"));
    expect(entryText()).toContain("ektesi.pdf");

    const form = await openEditForm(ENTRY_NOTE);
    const removeEktesi = () => within(form).getByRole("button", { name: (name) => name.startsWith("Αφαίρεση αρχείου") && name.includes("ektesi.pdf") });
    const confirm = async () => {
      const dialog = await screen.findByRole("dialog");
      const button = within(dialog).getAllByRole("button").find((b) => /^(Αφαίρεση|Διαγραφή)/.test(norm(b.getAttribute("aria-label") ?? b.textContent)));
      expect(button, "a confirm button in the dialog").toBeDefined();
      await userEvent.click(button as HTMLElement);
    };

    // The dialog names the file; cancelling sends nothing.
    await userEvent.click(removeEktesi());
    const dialog = await screen.findByRole("dialog");
    expect(norm(dialog.textContent)).toContain("ektesi.pdf");
    await userEvent.click(within(dialog).getByRole("button", { name: "Άκυρο" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(deletes()).toHaveLength(0);
    expect(entryText()).toContain("ektesi.pdf");

    // The API answers 500: the file stays, with an error in Greek and a retry control.
    api.removalFails = true;
    await userEvent.click(removeEktesi());
    await confirm();
    await waitFor(() => expect(deletes()).toHaveLength(1));
    await waitFor(() => expect(screen.queryAllByRole("alert").some((alert) => GREEK_LETTERS.test(alert.textContent ?? ""))).toBe(true));
    expect(entryText()).toContain("ektesi.pdf");
    const retry = screen.getAllByRole("button", { name: /^(Δοκιμάστε ξανά|Δοκιμή ξανά|Επανάληψη)/ })[0] as HTMLElement;

    // The fault is gone: the retry sends exactly one more request, for ektesi.pdf, and the entry keeps apofasi.pdf only.
    api.removalFails = false;
    await userEvent.click(retry);
    if (screen.queryByRole("dialog")) await confirm();
    await waitFor(() => expect(deletes()).toHaveLength(2));
    expect(deletes().map((request) => request.path)).toEqual([`/attachments/${ektesi?.id}`, `/attachments/${ektesi?.id}`]);
    await waitFor(() => {
      expect(entryText()).toContain("apofasi.pdf");
      expect(entryText()).not.toContain("ektesi.pdf");
    });

    // TL is offered no way to remove a file.
    cleanup();
    api.setUser("TL");
    await openMatterPage();
    const seen = await waitFor(() => entryWith(ENTRY_NOTE));
    expect(editButton(seen)).toHaveLength(0);
    expect(within(main()).queryAllByRole("button", { name: /^Αφαίρεση αρχείου/ })).toHaveLength(0);
  });
});

describe("composer: owner of the next step", () => {
  usePinnedBrowserClock();

  it("AC-A11Y-5: the select that sets the owner of the next step has an accessible name, its options are full names such as 'Μαρία Θεοδωρίδου' and 'Θοδωρής Λαζαρίδης', none is initials alone and 'Μαρία Θεοδωρίδου' is selected", async () => {
    installOfficeApi();
    await openMatterPage();
    await userEvent.click(await screen.findByRole("button", { name: /^Τι έγινε στον φάκελο;/ }));
    await userEvent.type(await screen.findByRole("textbox", { name: "Νέο επόμενο βήμα" }), "Ενημέρωση πελάτη");

    const owner = screen.getByRole("combobox", { name: /^Υπεύθυνος/ });
    expect(owner).toHaveAccessibleName(/^Υπεύθυνος/);
    const options = within(owner).getAllByRole("option").map((option) => norm(option.textContent));
    expect(options).toEqual(expect.arrayContaining(["Μαρία Θεοδωρίδου", "Θοδωρής Λαζαρίδης"]));
    const initials = USERS.map((user) => user.ini);
    for (const option of options) {
      expect(initials, `option "${option}" is not initials alone`).not.toContain(option);
      expect(option, `option "${option}" is a full name`).toMatch(/\S+\s+\S+/);
    }
    expect(owner).toHaveDisplayValue("Μαρία Θεοδωρίδου");
  });
});
