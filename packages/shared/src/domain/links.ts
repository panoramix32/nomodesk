// Dropbox references and event links (SPEC §4.6, §5.2, §8).
import { z } from "zod";
import type { LinkKind } from "../common.js";
import { freeTextCheck } from "./text.js";

export const DROPBOX_HOME = "https://www.dropbox.com/home/";
export const LINK_URL_MAX = 2048;
export const LINK_LABEL_MAX = 300;
export const LINKS_PER_EVENT_MAX = 10;
export const LINK_SCHEMES = ["https", "http", "message"] as const;


const HTTP_URL = /^https?:\/\//i;
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;
const CONTROL_OR_SPACE = /[\x00-\x20\x7f]/;

/**
 * Link for a Dropbox reference: a stored `http(s)` URL is returned unchanged; a path (`Πελάτες/ΒΟΡΤΥΠ`) is opened under
 * `https://www.dropbox.com/home/` with every path segment percent-encoded.
 */
export function dropboxUrl(ref: string): string {
  const trimmed = ref.trim();
  if (HTTP_URL.test(trimmed)) return trimmed;
  const path = trimmed
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return DROPBOX_HOME + path;
}

/** True for an allowed link: `https`, `http` (a parseable URL with a host) or `message:` (Mail.app), no spaces. */
export function isAllowedLinkUrl(url: string): boolean {
  if (url.length === 0 || url.length > LINK_URL_MAX || CONTROL_OR_SPACE.test(url)) return false;
  const scheme = SCHEME.exec(url)?.[1]?.toLowerCase();
  if (scheme === "message") return url.length > "message:".length;
  if (scheme !== "http" && scheme !== "https") return false;
  try {
    const parsed = new URL(url);
    return parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Kind of a stored link: `dropbox` for dropbox.com hosts, `email` for `message:`/`mailto:` URLs, otherwise `other`. */
export function inferLinkKind(url: string): LinkKind {
  const scheme = SCHEME.exec(url)?.[1]?.toLowerCase();
  if (scheme === "message" || scheme === "mailto") return "email";
  if (scheme === "http" || scheme === "https") {
    const host = hostOf(url);
    if (host && (host === "dropbox.com" || host.endsWith(".dropbox.com") || host === "db.tt")) return "dropbox";
  }
  return "other";
}

/** One-line text rule of SPEC §5.2 first, so a control character is named as such and not only as a bad URL. */
const singleLine = freeTextCheck({ multiline: false });

export const LinkUrl = z
  .string()
  .superRefine(singleLine)
  .max(LINK_URL_MAX)
  .refine(isAllowedLinkUrl, { message: "link.invalid-url" });

const EventLinkObject = z.strictObject({
  url: LinkUrl,
  label: z.string().superRefine(singleLine).trim().max(LINK_LABEL_MAX).nullish(),
});

/**
 * One link of an event in a request: `{ url, label? }`, or the bare URL string as a shorthand. Schemes `https`,
 * `http` and `message` only, at most 2 048 characters. The kind is inferred by the server (`inferLinkKind`).
 */
export const EventLinkInput = z.union([
  LinkUrl.transform((url) => ({ url, label: null as string | null })),
  EventLinkObject,
]);
export type EventLinkInput = z.input<typeof EventLinkInput>;
export type EventLinkValue = z.output<typeof EventLinkInput>;
