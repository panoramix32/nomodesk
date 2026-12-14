// Wave 1 acceptance, Σήμερα. Component level: /today is rendered by its route path inside the signed-in layout, with
// the demo seed served by MSW on the reference day 14/12/2026 (2 overdue, 6 for today, 11 in the next four days).
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ACTIONS, CLIENTS, MATTERS, TODAY } from "../fixtures/demo-data";
import { actionByTitle, ids, installDemoApi, personInitials, personName } from "../fixtures/demo-api";
import {
  CHECKBOXES,
  HEADINGS,
  before,
  between,
  heading,
  literal,
  main,
  markers,
  norm,
  regionOf,
  within,
} from "../fixtures/dom";
import { renderRoute } from "../fixtures/route";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const FINAL_DRAFT = "Τελικό σχέδιο σύμβασης εκτελούντος — εργαστήριο αναλύσεων";
const SECTION = { overdue: "Εκπρόθεσμα", today: "Σήμερα", upcoming: "Επόμενες 4 ημέρες" } as const;
type SectionKey = keyof typeof SECTION;

const matterOf = (action: { m: string }) => MATTERS.find((m) => m.id === action.m)!;
const clientOf = (action: { m: string }) => CLIENTS.find((c) => c.id === matterOf(action).client)!;

async function openToday(options: Parameters<typeof installDemoApi>[0] = {}) {
  const api = installDemoApi(options);
  const rendered = await renderRoute("/today");
  expect(rendered.found, "a page exists at /today").toBe(true);
  await screen.findByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ });
  return api;
}

const sectionHeading = (key: SectionKey, count: number): HTMLElement =>
  heading(new RegExp(`^${SECTION[key]}\\s*${count}$`));

/** The heading of a section whatever its count is (counts change while a test acts). */
const sectionHeadingAny = (key: SectionKey): HTMLElement => heading(new RegExp(`^${SECTION[key]}\\s*\\d+$`));

/** Start and end of a section in document order: its heading, and the heading that closes it. */
function bounds(key: SectionKey): { start: HTMLElement; end: HTMLElement | null } {
  const order: SectionKey[] = ["overdue", "today", "upcoming"];
  const next = order[order.indexOf(key) + 1];
  const log = screen.queryByRole("heading", { name: "Καταγράφηκαν σήμερα" });
  const start = sectionHeadingAny(key);
  return { start, end: next ? sectionHeadingAny(next) : log && before(start, log) ? log : null };
}

function checkboxFor(title: string): HTMLElement {
  return within(main()).getByRole("checkbox", { name: literal(title) });
}

/** The row of a step: the largest ancestor of its checkbox that holds no other checkbox and no section heading. */
function rowOf(checkbox: HTMLElement): HTMLElement {
  const sectionHeadings = [
    ...["overdue", "today", "upcoming"].map((key) => sectionHeadingAny(key as SectionKey)),
    ...screen.queryAllByRole("heading", { name: "Καταγράφηκαν σήμερα" }),
  ];
  let row: HTMLElement = checkbox;
  for (let parent = checkbox.parentElement; parent && parent !== main(); parent = parent.parentElement) {
    const crowded = parent.querySelectorAll(CHECKBOXES).length > 1 || sectionHeadings.some((h) => parent.contains(h));
    if (crowded) break;
    row = parent;
  }
  return row;
}

const plusButton = (title: string, minutes: 15 | 30): HTMLElement => {
  const found = within(main()).getAllByRole("button", {
    name: (name) => name.includes(title) && name.includes(String(minutes)),
  });
  return found[0] as HTMLElement;
};

/** The "Καταγράφηκαν σήμερα" panel and its entries. */
function logPanel(): { panel: HTMLElement; entries: HTMLElement[] } {
  const panel = regionOf(heading("Καταγράφηκαν σήμερα"));
  return { panel, entries: within(panel).queryAllByRole("listitem") };
}

describe("Σήμερα", () => {
  it("AC-TODAY-1: shows Εκπρόθεσμα 2, Σήμερα 6 and Επόμενες 4 ημέρες 11, rows grouped by owner with MT first, the overdue wording and the word Προθεσμία", async () => {
    await openToday();
    sectionHeading("overdue", 2);
    sectionHeading("today", 6);
    sectionHeading("upcoming", 11);

    // Grouped by owner (the default), the signed-in user's group before any other.
    const { start, end } = bounds("today");
    const range = document.createRange();
    range.setStartAfter(start);
    if (end) range.setEndBefore(end);
    const text = norm(range.toString());
    const positions = ["Μαρία Θεοδωρίδου", "Κατερίνα Μπέη", "Νίκος Παπαδάκης", "Θοδωρής Λαζαρίδης"].map((name) =>
      text.indexOf(name),
    );
    expect(positions.every((position) => position >= 0), "every owner of a step for today heads a group").toBe(true);
    expect(positions[0]).toBe(Math.min(...positions));

    // Overdue rows say since when; deadline rows carry the word.
    const overdue = ACTIONS.find((a) => a.due === "2026-12-11")!;
    expect(norm(rowOf(checkboxFor(overdue.t)).textContent)).toMatch(/εκπρόθεσμο από 11\/12/);
    const deadline = ACTIONS.find((a) => a.deadline && a.due > TODAY && a.due <= "2026-12-18")!;
    expect(norm(rowOf(checkboxFor(deadline.t)).textContent)).toContain("Προθεσμία");
    const ordinary = actionByTitle("Σχέδιο απάντησης στο αντεξώδικο");
    expect(norm(rowOf(checkboxFor(ordinary.t)).textContent)).not.toContain("Προθεσμία");
  });

  it("AC-TODAY-3: 'Μόνο εμένα' keeps only MT's steps (2 today, 2 in the next four days), says so for the empty overdue list and is pressed", async () => {
    await openToday();
    const toggle = screen.getByRole("button", { name: "Μόνο εμένα" });
    await userEvent.click(toggle);

    await screen.findByRole("heading", { name: /^Σήμερα\s*2$/ });
    sectionHeading("upcoming", 2);
    expect(await screen.findByText("Κανένα εκπρόθεσμο βήμα σας.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Μόνο εμένα" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Όλο το γραφείο" })).toHaveAttribute("aria-pressed", "false");
    // Other people's steps are gone, hers are still there.
    expect(screen.queryByRole("checkbox", { name: literal("Συγκέντρωση ανεξόφλητων τιμολογίων 2026") })).toBeNull();
    expect(checkboxFor(FINAL_DRAFT)).toBeInTheDocument();
  });

  it("AC-TODAY-4: grouped 'Ανά φάκελο', each group heading is a matter code with the client's short name and the 6 steps for today sit under 6 matter headings", async () => {
    await openToday();
    await userEvent.click(screen.getByRole("button", { name: "Ανά φάκελο" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Ανά φάκελο" })).toHaveAttribute("aria-pressed", "true"));

    const { start, end } = bounds("today");
    const groups = between(HEADINGS, start, end);
    expect(groups).toHaveLength(6);

    const forToday = ACTIONS.filter((a) => a.due === TODAY && !a.done);
    expect(new Set(forToday.map((a) => a.m)).size).toBe(6);
    for (const action of forToday) {
      const code = matterOf(action).code;
      const owner = groups.filter((group) => before(group, checkboxFor(action.t))).at(-1);
      expect(owner, `a group heading precedes the step ${code}`).toBeDefined();
      const label = norm(owner?.textContent);
      expect(label).toContain(code);
      expect(label).toContain(clientOf(action).short);
    }
  });

  it("AC-TODAY-5: grouped as 'Λίστα', no group headings are shown and each row shows its matter code, client and owner initials", async () => {
    await openToday();
    await userEvent.click(screen.getByRole("button", { name: "Λίστα" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Λίστα" })).toHaveAttribute("aria-pressed", "true"));

    for (const key of ["overdue", "today", "upcoming"] as const) {
      const { start, end } = bounds(key);
      expect(between(HEADINGS, start, end), `no group headings in the ${SECTION[key]} section`).toHaveLength(0);
    }
    const open = ACTIONS.filter((a) => !a.done && a.due <= "2026-12-18");
    expect(open).toHaveLength(19);
    for (const action of open) {
      const row = rowOf(checkboxFor(action.t));
      const text = norm(row.textContent);
      expect(text, `code in the row of ${action.id}`).toContain(matterOf(action).code);
      expect(text, `client in the row of ${action.id}`).toContain(clientOf(action).short);
      const hasInitials = text.includes(personInitials(action.who));
      const hasName = row.querySelector(`[aria-label="${personName(action.who)}"]`) !== null;
      expect(hasInitials || hasName, `owner in the row of ${action.id}`).toBe(true);
    }
  });

  it("AC-TODAY-6: 'Καταγράφηκαν σήμερα' lists Φ-2026/041 30′ then Φ-2026/033 15′ with 45′ for MT and 45′ for the office", async () => {
    await openToday();
    const { panel, entries } = logPanel();
    expect(entries).toHaveLength(2);
    expect(norm(entries[0]?.textContent)).toContain("Φ-2026/041");
    expect(norm(entries[0]?.textContent)).toContain("30′");
    expect(norm(entries[1]?.textContent)).toContain("Φ-2026/033");
    expect(norm(entries[1]?.textContent)).toContain("15′");
    expect(norm(panel.textContent).match(/45′/g) ?? []).toHaveLength(2);
  });

  it("AC-TIME-1: +15′ on a step shows 'καταγράφηκαν 15′ σήμερα', a toast naming Φ-2026/051, the new entry first and highlighted, both totals '1 ώ', and focus on the button", async () => {
    const api = await openToday();
    const button = plusButton(FINAL_DRAFT, 15);
    const buttonName = button.getAttribute("aria-label") ?? button.textContent ?? "";
    await userEvent.click(button);

    await waitFor(() => expect(norm(rowOf(checkboxFor(FINAL_DRAFT)).textContent)).toContain("καταγράφηκαν 15′ σήμερα"));
    expect(api.writes()).toContain(`POST /actions/${actionId(FINAL_DRAFT)}/quick-time`);
    await waitFor(() => expect(document.querySelector(".toast-region")?.textContent ?? "").toContain("Φ-2026/051"));

    await waitFor(() => {
      const { entries } = logPanel();
      expect(entries).toHaveLength(3);
      expect(norm(entries[0]?.textContent)).toContain("Φ-2026/051");
      expect(norm(entries[0]?.textContent)).toContain("15′");
    });
    const { panel, entries } = logPanel();
    const [fresh, other] = [entries[0] as HTMLElement, entries[1] as HTMLElement];
    const own = markers(fresh);
    const siblings = markers(other);
    expect([...own].some((marker) => !siblings.has(marker)), "the new entry is marked apart from the others").toBe(true);
    expect(norm(panel.textContent).match(/1 ώ/g) ?? []).toHaveLength(2);

    const focused = document.activeElement as HTMLElement;
    expect(focused.tagName).toBe("BUTTON");
    expect(focused).toHaveAccessibleName(buttonName);
  });

  it("AC-ACT-5: ticking a step removes its row, lowers Σήμερα to 5 and the toast 'Ολοκληρώθηκε: …' offers 'Αναίρεση', which puts the step back", async () => {
    const api = await openToday();
    await userEvent.click(checkboxFor(FINAL_DRAFT));

    await waitFor(() => expect(screen.queryByRole("checkbox", { name: literal(FINAL_DRAFT) })).toBeNull());
    await screen.findByRole("heading", { name: /^Σήμερα\s*5$/ });
    expect(api.writes()).toContain(`POST /actions/${actionId(FINAL_DRAFT)}/complete`);

    await waitFor(() => expect(document.querySelector(".toast-region")?.textContent ?? "").toContain("Ολοκληρώθηκε:"));
    const toast = document.querySelector(".toast-region") as HTMLElement;
    await userEvent.click(within(toast).getByRole("button", { name: "Αναίρεση" }));

    expect(await screen.findByRole("checkbox", { name: literal(FINAL_DRAFT) })).toBeInTheDocument();
    await screen.findByRole("heading", { name: /^Σήμερα\s*6$/ });
    expect(api.writes()).toContain(`POST /actions/${actionId(FINAL_DRAFT)}/reopen`);
  });
});

function actionId(title: string): string {
  return ids.action(actionByTitle(title).id);
}
