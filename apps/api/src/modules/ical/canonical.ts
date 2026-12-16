// The canonical path of the calendar feed (SPEC §4.10, ADR-35; wave 4). The feed is served only when the request target,
// as the client sent it, has the path `/ical/<token>/nomodesk.ics`: the literal segments `ical` and `nomodesk.ics`,
// single slashes, and a token segment of base64url characters (so no `%`). Caddy's log filter redacts the token of
// exactly that spelling (and more), so every spelling that is served is one the edge log does not keep. Any other
// spelling that the router decodes to the feed route (`/%69cal/…`, `nomodesk%2Eics`, a percent-encoded character in
// the token) is answered like an unknown token by the route (routes.ts).
//
// The judgement is made on the raw target, before the router's decoding and before the token is hashed. A request that
// framework-errors.ts routed again with a rewritten URL is judged by its first target (`firstTarget`). The query string
// (from the first `?`, or a `#` as the router splits it) and an origin of an absolute-form target are not part of the
// path, so `?x=1` and `http://host/ical/…` are served as they are redacted at the edge.

import { FEED_FILE_NAME } from "./token.js";

/** The characters of a token we issue: 32 random bytes in base64url, no padding (token.ts). */
export const FEED_TOKEN_SEGMENT = /^[A-Za-z0-9_-]+$/;
export const FEED_PATH_PREFIX = "/ical/";
const FEED_FILE = `/${FEED_FILE_NAME}`;

/** The path of a request target: origin of an absolute form dropped, cut at the first `?` or `#`. */
export function targetPath(target: string): string {
  const withoutOrigin = target.replace(/^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/?#]*/, "");
  const cut = withoutOrigin.search(/[?#]/);
  return cut === -1 ? withoutOrigin : withoutOrigin.slice(0, cut);
}

/**
 * True when `target` (the request target as it arrived) is the canonical feed path of `token` (the route parameter the
 * router decoded from it). Both must agree: the raw path is exactly `/ical/<token>/nomodesk.ics` and the token segment
 * holds base64url characters only, so nothing in it was percent-encoded.
 */
export function isCanonicalFeedTarget(target: string, token: string): boolean {
  if (!FEED_TOKEN_SEGMENT.test(token)) return false;
  return targetPath(target) === `${FEED_PATH_PREFIX}${token}${FEED_FILE}`;
}
