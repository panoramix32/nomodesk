// DOM helpers for the screen tests: they read a rendered page the way a user scans it (text, order, nearest
// container), so a test does not depend on class names or on the exact element a builder chose.
import { configure, screen, within } from "@testing-library/react";

// A failed query reports its message without dumping the whole page: the DOM of a full screen buries the reason.
configure({ getElementError: (message) => new Error(message ?? "element not found") });

/** Collapses whitespace so "13\n  νομικές" and "13 νομικές" compare equal. */
export const norm = (text: string | null | undefined): string => (text ?? "").replace(/\s+/g, " ").trim();

/** A RegExp that matches `text` literally. */
export const literal = (text: string): RegExp => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

const lower = (text: string): string => norm(text).toLocaleLowerCase("el-GR");

/** What a person can read on an element: its text plus the accessible names (initials badges, icons) inside it. */
function searchText(element: Element): string {
  const names = [element, ...Array.from(element.querySelectorAll("[aria-label]"))]
    .map((node) => node.getAttribute("aria-label") ?? "")
    .join(" ");
  return `${element.textContent ?? ""} ${names}`;
}

export const main = (): HTMLElement => screen.getByRole("main");

/**
 * The smallest element under `root` whose text holds every string in `required` and none in `forbidden`
 * (case-insensitive). A card, a row or a block is whatever the builder made it: this finds the tightest one.
 */
export function smallestElementWith(root: Element, required: string[], forbidden: string[] = []): Element | null {
  const need = required.map(lower);
  const avoid = forbidden.map(lower);
  const matches = (element: Element): boolean => {
    const text = lower(searchText(element));
    return need.every((part) => text.includes(part)) && !avoid.some((part) => text.includes(part));
  };
  const candidates = [root, ...Array.from(root.querySelectorAll("*"))].filter(matches);
  return candidates.find((candidate) => !Array.from(candidate.children).some(matches)) ?? null;
}

/** Document order: true when `a` comes before `b`. */
export const before = (a: Node, b: Node): boolean => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

/** Elements matching `selector` that lie after `start` and before `end` in document order (`end` null = to the end). */
export function between(selector: string, start: Element, end: Element | null, root: ParentNode = document): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
    (element) =>
      before(start, element) && !start.contains(element) && (end === null || (before(element, end) && !element.contains(end))),
  );
}

export const HEADINGS = 'h1, h2, h3, h4, h5, h6, [role="heading"]';
export const CHECKBOXES = 'input[type="checkbox"], [role="checkbox"]';

/** A heading of the page by its exact accessible name (a RegExp for names with a count). */
export const heading = (name: string | RegExp): HTMLElement => screen.getByRole("heading", { name });

/** The distinct matter codes written anywhere under `root`, in order of appearance. */
export function matterCodes(root: Element): string[] {
  return [...new Set(norm(root.textContent).match(/Φ-\d{4}\/\d{3}/g) ?? [])];
}

/** "Marked" in a way a test can see: pressed, selected, current. */
export function isMarked(element: Element | null): boolean {
  if (!element) return false;
  const on = (name: string) => {
    const value = element.getAttribute(name);
    return value !== null && value !== "false";
  };
  return on("aria-pressed") || on("aria-selected") || on("aria-current") || on("aria-checked");
}

/** Class tokens and attributes that set an element apart (used to see that one row is highlighted among its siblings). */
export function markers(element: Element): Set<string> {
  const found = new Set<string>();
  element.classList.forEach((token) => found.add(`class:${token}`));
  for (const attribute of Array.from(element.attributes)) {
    if (["class", "id", "style", "key"].includes(attribute.name)) continue;
    found.add(`${attribute.name}=${attribute.value}`);
  }
  return found;
}

/** Text of the elements an input points at as its error or description. */
export function errorTextOf(field: HTMLElement): string {
  const ids = [field.getAttribute("aria-describedby"), field.getAttribute("aria-errormessage")]
    .filter(Boolean)
    .join(" ")
    .split(/\s+/)
    .filter(Boolean);
  return norm(ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" "));
}

/** The nearest ancestor of `from` (including itself) matching `selector`, falling back to its parent. */
export function regionOf(from: Element, selector = "aside, section, [role='region'], [role='complementary']"): HTMLElement {
  return (from.closest(selector) ?? from.parentElement ?? from) as HTMLElement;
}

export { within };
