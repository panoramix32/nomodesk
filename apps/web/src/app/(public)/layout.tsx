import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Main } from "@/components/shell/Main";
import "@/features/auth/auth.css";
import { PublicFooter } from "@/features/legal/PublicFooter";
import "@/features/legal/legal.css";

// The icon the public pages declare, so the browser does not ask for a /favicon.ico that does not exist (a 404 in the
// console costs the Lighthouse best-practices score of /signin).
export const metadata: Metadata = { icons: { icon: { url: "/favicon.svg", type: "image/svg+xml" } } };

/**
 * Pages without a session (sign-in, password recovery, the legal pages of T-40). There is no header: the page is the
 * `main` landmark, and the footer under it links the three legal pages. `pub` drops the content width and padding of
 * `wrap`, so each page lays itself out: the sign-in page is full-bleed, the recovery pages use `auth-card`, the legal
 * pages their own `legal` column.
 */
export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="pub-shell">
      <Main className="pub">{children}</Main>
      <PublicFooter />
    </div>
  );
}
