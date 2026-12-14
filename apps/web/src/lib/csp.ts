// Content-Security-Policy of every HTML response (set per request by src/proxy.ts, with a fresh nonce).
// - scripts: only 'self' files and the nonce (strict-dynamic lets the nonced bootstrap load the rest); no inline script
// - connect-src: this origin and the API origin, nothing else; no third-party origin is ever requested
// - frame-ancestors 'none': the app cannot be framed
export interface CspOptions {
  nonce: string;
  /** Origin of the API (NEXT_PUBLIC_API_URL); its path, if any, is dropped. */
  apiUrl: string;
  /** React needs eval in development only. */
  dev?: boolean;
  /** Adds upgrade-insecure-requests (set when the site itself is served over https). */
  upgradeInsecure?: boolean;
}

export function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

export function buildCsp({ nonce, apiUrl, dev = false, upgradeInsecure = false }: CspOptions): string {
  const api = originOf(apiUrl);
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    // Inline style attributes (computed widths, positions) cannot carry a nonce; they cannot run script.
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${api ? ` ${api}` : ""}${dev ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  if (upgradeInsecure) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

/** A fresh, unguessable nonce (base64 of 16 random bytes). */
export function makeNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
