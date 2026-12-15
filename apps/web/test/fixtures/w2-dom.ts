// Helpers shared by the wave 2 screen tests: a browser clock pinned far from the reference day, the page's live regions
// and toast, inert and focus checks, and the row of a step on Σήμερα. They read the page the way a person does.
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { CHECKBOXES, literal, main, norm, within } from "./dom";

/** The browser's own idea of "now" in every wave 2 test: 3 March 2031. Nothing may use it to decide what is overdue or today. */
export const BROWSER_NOW = "2031-03-03T10:00:00+02:00";

/** Registers hooks that pin `Date` (timers keep running) for the tests of the enclosing describe. */
export function usePinnedBrowserClock(): void {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(BROWSER_NOW));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}

/** The text of the toast region (what is shown at the bottom of the screen). */
export const toastText = (): string => norm(document.querySelector(".toast-region")?.textContent);

/** The text of every polite live region and status/alert element on the page. */
export function announcements(): string {
  return norm(
    Array.from(document.querySelectorAll('[aria-live], [role="status"], [role="alert"]'))
      .map((node) => node.textContent ?? "")
      .join(" "),
  );
}

/** An element, or one of its ancestors, is inert (the attribute, or the DOM property the dialog primitive sets). */
export function isInert(element: Element | null): boolean {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if ((node as HTMLElement).inert === true || node.hasAttribute("inert")) return true;
  }
  return false;
}

export const activeElement = (): HTMLElement => document.activeElement as HTMLElement;

/** The row of a step on Σήμερα: the largest ancestor of its checkbox that holds no other checkbox and no heading. */
export function rowOfStep(checkbox: HTMLElement): HTMLElement {
  let row: HTMLElement = checkbox;
  for (let parent = checkbox.parentElement; parent && parent !== main(); parent = parent.parentElement) {
    const crowded = parent.querySelectorAll(CHECKBOXES).length > 1 || parent.querySelector('h1, h2, h3, [role="heading"]') !== null;
    if (crowded) break;
    row = parent;
  }
  return row;
}

/** The checkbox of a step on Σήμερα by its title. */
export const stepCheckbox = (title: string): HTMLElement => within(main()).getByRole("checkbox", { name: literal(title) });

/** The buttons of the page whose accessible name starts with `prefix` and names the step `title`. */
export function stepButton(prefix: string, title: string): HTMLElement {
  return within(main()).getAllByRole("button", { name: (name) => name.startsWith(prefix) && name.includes(title) })[0] as HTMLElement;
}

/** The dialog that is open. */
export const openDialog = (): HTMLElement => screen.getByRole("dialog");

export const GREEK_LETTERS = /[Α-Ωα-ωΆ-Ώά-ώ]/;

/** What a person can read on an element: its text, plus the accessible names and tooltips inside it. */
export function readable(element: Element): string {
  const extra = Array.from(element.querySelectorAll("[aria-label], [title]"))
    .map((node) => `${node.getAttribute("aria-label") ?? ""} ${node.getAttribute("title") ?? ""}`)
    .join(" ");
  return norm(`${element.textContent ?? ""} ${extra}`);
}

/** ISO date as the screens write it: 2027-01-14 becomes 14/01/2027. */
export const dmy = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * The row of a read-only step: from the element that holds its title up to the largest ancestor that holds none of the
 * other titles. `root` is where the search stops (default: the main region).
 */
export function readRowOf(title: string, others: string[], root: HTMLElement = main()): HTMLElement {
  let row = within(root).getByText(title);
  while (row.parentElement && row.parentElement !== root && !others.some((other) => row.parentElement?.textContent?.includes(other))) {
    row = row.parentElement;
  }
  return row;
}

/** The row of a step in edit mode: from its text field up to the largest ancestor that holds no other step's text field. */
export function editRowOf(title: string, root: HTMLElement = main()): HTMLElement {
  const field = within(root).getByRole("textbox", { name: `Κείμενο βήματος: ${title}` });
  let row: HTMLElement = field;
  while (row.parentElement && row.parentElement !== root && within(row.parentElement).queryAllByRole("textbox", { name: /^Κείμενο βήματος:/ }).length === 1) {
    row = row.parentElement;
  }
  return row;
}

/**
 * The card or line of a matter: from the element that shows its code up to the largest ancestor that shows no other
 * code of `others`. `root` is where the search stops (default: the main region).
 */
export function cardOf(code: string, others: string[], root: HTMLElement = main()): HTMLElement {
  let card = within(root).getAllByText(code)[0] as HTMLElement;
  while (card.parentElement && card.parentElement !== root && !others.some((other) => card.parentElement?.textContent?.includes(other))) {
    card = card.parentElement;
  }
  return card;
}
