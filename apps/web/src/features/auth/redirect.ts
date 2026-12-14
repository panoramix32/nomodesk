// Where the browser goes after a successful sign-in (SPEC §5.0): the ready screen on the first login, otherwise the page
// the visitor wanted (`next`, same-origin paths only) or Σήμερα.

export const HOME_PATH = "/today";
export const READY_PATH = "/ready";

const BASE = "http://same-origin.invalid";
// Paths a visitor must not be sent back to after signing in: the public auth pages themselves.
const PUBLIC_AUTH = /^\/(signin|forgot-password|reset-password)(\/|$)/;

/**
 * `next` when it is a path on this site, otherwise null. Accepted: a single leading `/` followed by anything that keeps
 * the URL on this origin. Refused: absolute URLs, protocol-relative `//host`, `/\host` (browsers read `\` as `/`),
 * control characters and whitespace (some browsers strip them, turning `/\t/host` into `//host`), and the auth pages.
 */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || next.length > 2048) return null;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  if (/[\u0000- \u007f\\]/.test(next)) return null;
  let parsed: URL;
  try {
    parsed = new URL(next, BASE);
  } catch {
    return null;
  }
  if (parsed.origin !== BASE) return null;
  if (PUBLIC_AUTH.test(parsed.pathname)) return null;
  return parsed.pathname + parsed.search + parsed.hash;
}

/** The first page after signing in. */
export function postSignInPath(firstLogin: boolean, next: string | null | undefined): string {
  if (firstLogin) return READY_PATH;
  return safeNext(next) ?? HOME_PATH;
}
