import type { ReactNode } from "react";

/** The URL when it is a plain http or https address, otherwise null (no `javascript:`, `data:`, `message:` links). */
export function safeHttpUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

export interface ExternalLinkProps {
  href: string;
  className?: string;
  children: ReactNode;
}

/**
 * A link to another site: opens in a new tab and does not hand the opener over. An address that is not http(s) is
 * shown as plain text, never as a link.
 */
export function ExternalLink({ href, className, children }: ExternalLinkProps) {
  const safe = safeHttpUrl(href);
  if (!safe) return <span className={className}>{children}</span>;
  return (
    <a className={className} href={safe} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}
