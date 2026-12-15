// The links of an entry being corrected, with no React in them: the draft copy the form edits, the checks of one address
// (the shared schema, so the form and the server agree), and the request list. Nothing here is logged or stored outside the
// form's draft.
import {
  LINKS_PER_EVENT_MAX,
  LinkUrl,
  textFault,
  type EventLink,
  type EventLinkInput,
} from "@nomodesk/shared";

/** One link of the draft copy. `removed` marks a link taken out that the user can still bring back before saving. */
export interface LinkDraftItem {
  /** A key of the draft only (never sent): stable while the list is reordered. */
  key: string;
  url: string;
  label: string | null;
  removed: boolean;
}

export type LinkErrorKey = "linkInvalid" | "linkTooLong" | "linkSingleLine" | "linkEncoding" | "linksTooMany";

export type LinkCheck = { ok: true; url: string } | { ok: false; error: LinkErrorKey };

/** The draft copy of the links an entry holds now, in their stored order. */
export function draftLinksOf(links: readonly Pick<EventLink, "url" | "label">[]): LinkDraftItem[] {
  return links.map((link, index) => ({ key: `s${index}`, url: link.url, label: link.label ?? null, removed: false }));
}

/** The links the draft would store: the ones not taken out, in the order shown. */
export function keptLinks(items: readonly LinkDraftItem[]): LinkDraftItem[] {
  return items.filter((item) => !item.removed);
}

/**
 * One typed address against the shared rule (one line, no control character, at most 2 048 characters, `https`, `http` or
 * `message`). The text is trimmed first; an empty text is not a link and is the caller's to skip.
 */
export function checkLinkUrl(text: string): LinkCheck {
  const fault = textFault(text, { multiline: false });
  if (fault === "control-character") return { ok: false, error: "linkSingleLine" };
  if (fault === "encoding") return { ok: false, error: "linkEncoding" };
  const url = text.trim();
  const parsed = LinkUrl.safeParse(url);
  if (parsed.success) return { ok: true, url };
  return { ok: false, error: parsed.error.issues.some((issue) => issue.code === "too_big") ? "linkTooLong" : "linkInvalid" };
}

/** Adds one checked address at the end of the draft list, or says why not (the eleventh is refused). */
export function appendLink(
  items: readonly LinkDraftItem[],
  text: string,
  key: string,
): { ok: true; items: LinkDraftItem[] } | { ok: false; error: LinkErrorKey } {
  const checked = checkLinkUrl(text);
  if (!checked.ok) return checked;
  if (keptLinks(items).length >= LINKS_PER_EVENT_MAX) return { ok: false, error: "linksTooMany" };
  return { ok: true, items: [...items, { key, url: checked.url, label: null, removed: false }] };
}

/** The list with the item at `index` (in the full list) swapped with its neighbour among the kept ones; unchanged at an edge. */
export function moveLink(items: readonly LinkDraftItem[], key: string, direction: -1 | 1): LinkDraftItem[] {
  const from = items.findIndex((item) => item.key === key);
  if (from < 0) return [...items];
  let to = from + direction;
  while (to >= 0 && to < items.length && items[to]?.removed) to += direction;
  if (to < 0 || to >= items.length) return [...items];
  const next = [...items];
  [next[from], next[to]] = [next[to] as LinkDraftItem, next[from] as LinkDraftItem];
  return next;
}

export function setLinkRemoved(items: readonly LinkDraftItem[], key: string, removed: boolean): LinkDraftItem[] {
  return items.map((item) => (item.key === key ? { ...item, removed } : item));
}

type Comparable = { url: string; label?: string | null | undefined };

/** The same addresses and labels in the same order. */
export function sameLinkList(a: readonly Comparable[], b: readonly Comparable[]): boolean {
  return a.length === b.length && a.every((link, i) => link.url === b[i]?.url && (link.label ?? null) === (b[i]?.label ?? null));
}

/** The ordered list `PATCH /events/:id` takes; the array order is the stored order. */
export function toRequestLinks(items: readonly Comparable[]): Exclude<EventLinkInput, string>[] {
  return items.map((item) => ({ url: item.url, label: item.label ?? null }));
}
