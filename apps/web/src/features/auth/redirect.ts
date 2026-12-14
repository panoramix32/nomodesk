// Where the browser goes after a successful sign-in (SPEC §5.0): the ready screen on the first login, otherwise the page
// the visitor wanted (`next`, same-origin paths only) or the Today screen.

export const HOME_PATH = "/today";
export const READY_PATH = "/ready";

const BASE = "http://same-origin.invalid";
// Paths a visitor must not be sent back to after signing in: the public auth pages themselves.
const PUBLIC_AUTH = /^\/(signin|forgot-password|reset-password)(\/|$)/;
// An encoded slash or backslash in the path part: no route of the app has one, and a browser or router that decodes it
// later could read it as a path separator.
const ENCODED_SEPARATOR = /%(2f|5c)/i;

/** True when the text holds a control character, a space, DEL or a backslash (browsers strip or rewrite them). */
function hasUnsafeCharacter(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x20 || code === 0x7f || char === "\\") return true;
  }
  return false;
}

/** A path that a browser would read as protocol-relative (`//host`, `/\host`). */
function looksProtocolRelative(path: string): boolean {
  return path.startsWith("//") || path.startsWith("/\\");
}

/**
 * `next` when it is a path on this site, otherwise null. The input must start with a single `/` and carry no control
 * character, whitespace, backslash or encoded separator in its path. It is then normalised (dot segments such as `/./`,
 * `/a/..` and `%2e%2e` resolved) against a fixed base, and the NORMALISED result is checked again: it must stay on the
 * base origin and must not start with `//` or `/\`, because `/a/..//evil.example` normalises to `//evil.example`, which a
 * router reads as another host. The auth pages themselves are refused too.
 */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || next.length > 2048) return null;
  if (!next.startsWith("/") || looksProtocolRelative(next)) return null;
  if (hasUnsafeCharacter(next)) return null;
  const rawPath = next.split(/[?#]/, 1)[0] ?? "";
  if (ENCODED_SEPARATOR.test(rawPath)) return null;

  let parsed: URL;
  try {
    parsed = new URL(next, BASE);
  } catch {
    return null;
  }
  if (parsed.origin !== BASE) return null;
  const result = parsed.pathname + parsed.search + parsed.hash;
  if (!result.startsWith("/") || looksProtocolRelative(result) || hasUnsafeCharacter(result)) return null;
  if (PUBLIC_AUTH.test(parsed.pathname)) return null;
  return result;
}

/** The first page after signing in. */
export function postSignInPath(firstLogin: boolean, next: string | null | undefined): string {
  if (firstLogin) return READY_PATH;
  return safeNext(next) ?? HOME_PATH;
}
