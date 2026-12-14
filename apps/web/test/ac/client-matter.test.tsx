// Wave 1 acceptance, client card and matter page (read). Component level: each page is rendered by its route path inside
// the signed-in layout, with the demo seed served by MSW (client ΒΟΡΤΥΠ with 2 active and 2 archived matters; the matters
// Φ-2026/033 with its chain at 3 of 6 and Φ-2025/112, archived on 30/06/2026).
import { dropboxUrl } from "@nomodesk/shared";
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { ACTIONS, CLIENTS, EVENTS } from "../fixtures/demo-data";
import { UNKNOWN_ID, ids, installDemoApi, matterByCode, personName } from "../fixtures/demo-api";
import { main, norm, smallestElementWith, within } from "../fixtures/dom";
import { renderRoute } from "../fixtures/route";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const client = (short: string) => CLIENTS.find((c) => c.short === short)!;
const eventsOf = (code: string) => EVENTS.filter((e) => e.m === matterByCode(code).id);
const prefix = (text: string, length = 32) => text.slice(0, length);
const lastNoteOf = (code: string) =>
  [...eventsOf(code)].sort((a, b) => b.d.localeCompare(a.d) || (b.from ?? "").localeCompare(a.from ?? ""))[0]!.note;

describe("client card", () => {
  it("AC-CLIENT-1: the card of ΒΟΡΤΥΠ shows the status sentence, last event, overdue next step, two folder cards, the archive ledger, contact details and an external Dropbox link", async () => {
    installDemoApi();
    const vortyp = client("ΒΟΡΤΥΠ");
    const rendered = await renderRoute(`/clients/${ids.client(vortyp.id)}`);
    expect(rendered.found, "a page exists at /clients/<id>").toBe(true);
    await screen.findByRole("heading", { level: 1, name: vortyp.name });
    const root = main();

    // Status sentence, last event and next step.
    expect(screen.getByText(/2 ενεργοί φάκελοι, 2 αρχειοθετημένοι/)).toBeInTheDocument();
    expect(smallestElementWith(root, ["14/12/2026", "Μαρία Θεοδωρίδου", "Φ-2026/041"])).not.toBeNull();
    expect(screen.getByText(/εκπρόθεσμο από 11\/12\/2026/)).toBeInTheDocument();

    // Two folder cards, each quoting its last note and its next step with owner and date.
    const cards = [
      {
        code: "Φ-2026/041",
        other: "Φ-2026/057",
        note: prefix(lastNoteOf("Φ-2026/041")),
        step: ACTIONS.find((a) => a.id === "a4")!.t,
        owner: "Θοδωρής Λαζαρίδης",
        date: /11\/12/,
      },
      {
        code: "Φ-2026/057",
        other: "Φ-2026/041",
        note: prefix(lastNoteOf("Φ-2026/057")),
        step: ACTIONS.find((a) => a.id === "a5")!.t,
        owner: "Κατερίνα Μπέη",
        date: /σήμερα|14\/12/,
      },
    ];
    for (const card of cards) {
      const element = smallestElementWith(root, [card.code, card.note, card.step, card.owner], [card.other]);
      expect(element, `folder card ${card.code}`).not.toBeNull();
      expect(norm(element?.textContent)).toMatch(card.date);
    }

    // Archive ledger with the closing dates.
    expect(norm(screen.getByRole("row", { name: /Φ-2025\/112/ }).textContent)).toContain("30/06/2026");
    expect(norm(screen.getByRole("row", { name: /Φ-2024\/088/ }).textContent)).toContain("10/07/2024");

    // Contact details.
    for (const detail of ["Αντώνης Ζαφειρίου", vortyp.phone, vortyp.email]) {
      expect(norm(root.textContent), detail).toContain(detail);
    }

    // The Dropbox link opens in a new tab and does not hand the opener to the other site.
    const links = within(root)
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href") === dropboxUrl(vortyp.dropbox));
    expect(links.length).toBeGreaterThanOrEqual(1);
    expect(links[0]).toHaveAttribute("target", "_blank");
    expect(links[0]?.getAttribute("rel") ?? "").toMatch(/noopener/);
  });

  it("AC-CLIENT-2: an unknown client id shows 'Ο πελάτης δεν βρέθηκε.' with a link to Φάκελοι, and the API answered 404", async () => {
    const api = installDemoApi();
    const rendered = await renderRoute(`/clients/${UNKNOWN_ID}`);
    expect(rendered.found, "a page exists at /clients/<id>").toBe(true);

    expect(await screen.findByText("Ο πελάτης δεν βρέθηκε.")).toBeInTheDocument();
    const back = within(main()).getByRole("link", { name: new RegExp(messages.common.nav.register) });
    expect(back).toHaveAttribute("href", "/register");
    expect(api.calls).toContainEqual(expect.objectContaining({ method: "GET", path: `/clients/${UNKNOWN_ID}`, status: 404 }));
  });
});

describe("matter page", () => {
  it("AC-MATTER-1: Φ-2026/033 shows header, client, people with the external associate marked, billable time and Dropbox link, 5 timeline entries newest first and the chain at 3 of 6 with step 4 current", async () => {
    installDemoApi();
    const matter = matterByCode("Φ-2026/033");
    const rendered = await renderRoute(`/matters/${ids.matter(matter.id)}`);
    expect(rendered.found, "a page exists at /matters/<id>").toBe(true);
    await screen.findByRole("heading", { level: 1, name: matter.title });
    const root = main();

    // Header: code, category and title.
    expect(smallestElementWith(root, [matter.code, "Κληρονομικό"], [matter.title])).not.toBeNull();

    // Left column: client, people, billable time, Dropbox link.
    const owner = client("Ραφαηλίδης");
    expect(within(root).getByRole("link", { name: owner.name })).toHaveAttribute("href", `/clients/${ids.client(owner.id)}`);
    for (const key of matter.people) expect(norm(root.textContent), key).toContain(personName(key));
    const external = smallestElementWith(root, ["Χρυσούλα Δαμιανίδου", messages.common.externalPerson], ["Νίκος Παπαδάκης"]);
    expect(external, "the external associate is marked").not.toBeNull();
    expect(norm(root.textContent)).toContain("4 ώ 30′");
    const dropbox = within(root)
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href") === dropboxUrl(matter.dropbox));
    expect(dropbox.length).toBeGreaterThanOrEqual(1);

    // Timeline: five entries, newest first, each with date, time range, author, kind and note.
    const entries = eventsOf(matter.code).sort((a, b) => b.d.localeCompare(a.d) || (b.from ?? "").localeCompare(a.from ?? ""));
    expect(entries).toHaveLength(5);
    const notes = entries.map((e) => prefix(e.note));
    const positions = notes.map((note) => norm(root.textContent).indexOf(note));
    expect(positions.every((position) => position >= 0), "every entry of the matter is listed").toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    for (const entry of entries) {
      const others = entries.filter((e) => e.id !== entry.id).map((e) => prefix(e.note));
      const [, month, day] = entry.d.split("-");
      const element = smallestElementWith(
        root,
        [prefix(entry.note), `${day}/${month}`, entry.from as string, entry.to as string, personName(entry.by), entry.kind],
        others,
      );
      expect(element, `timeline entry ${entry.id}`).not.toBeNull();
    }
    for (const other of EVENTS.filter((e) => e.m !== matter.id).slice(0, 5)) {
      expect(norm(root.textContent)).not.toContain(prefix(other.note));
    }

    // Right column: the chain, its progress and the current step.
    expect(screen.getByRole("heading", { name: "Αποδοχή κληρονομιάς" })).toBeInTheDocument();
    expect(screen.getByText("3 από 6 ολοκληρωμένα")).toBeInTheDocument();
    const current = within(root).getByText(ACTIONS.find((a) => a.id === "a8")!.t);
    const next = within(root).getByText(ACTIONS.find((a) => a.id === "a9")!.t);
    const mark = current.closest("[aria-current]");
    expect(mark, "step 4 carries aria-current").not.toBeNull();
    expect(mark?.getAttribute("aria-current")).not.toBe("false");
    expect(mark?.contains(next), "only step 4 is marked current").toBe(false);
  });

  it("AC-MATTER-3: the archived matter Φ-2025/112 shows 'Αρχειοθετήθηκε 30/06/2026' next to its code and its 3 timeline entries", async () => {
    installDemoApi();
    const matter = matterByCode("Φ-2025/112");
    const rendered = await renderRoute(`/matters/${ids.matter(matter.id)}`);
    expect(rendered.found, "a page exists at /matters/<id>").toBe(true);
    await screen.findByRole("heading", { level: 1, name: matter.title });
    const root = main();

    const entries = eventsOf(matter.code).sort((a, b) => b.d.localeCompare(a.d));
    expect(entries).toHaveLength(3);
    const notes = entries.map((e) => prefix(e.note));
    const near = smallestElementWith(root, [matter.code, "Αρχειοθετήθηκε 30/06/2026"], notes);
    expect(near, "the archive date sits next to the code").not.toBeNull();

    const positions = notes.map((note) => norm(root.textContent).indexOf(note));
    expect(positions.every((position) => position >= 0), "its three entries are listed").toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    for (const other of EVENTS.filter((e) => e.m !== matter.id).slice(0, 5)) {
      expect(norm(root.textContent)).not.toContain(prefix(other.note));
    }
  });

  it("AC-MATTER-7: an unknown matter id shows 'Ο φάκελος δεν βρέθηκε.' with a link to Φάκελοι", async () => {
    const api = installDemoApi();
    const rendered = await renderRoute(`/matters/${UNKNOWN_ID}`);
    expect(rendered.found, "a page exists at /matters/<id>").toBe(true);

    expect(await screen.findByText("Ο φάκελος δεν βρέθηκε.")).toBeInTheDocument();
    const back = within(main()).getByRole("link", { name: new RegExp(messages.common.nav.register) });
    expect(back).toHaveAttribute("href", "/register");
    expect(api.calls.some((call) => call.path === `/matters/${UNKNOWN_ID}` && call.status === 404)).toBe(true);
  });
});
