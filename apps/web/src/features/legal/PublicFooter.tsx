"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { LEGAL_PAGES } from "./content";

/** The footer of the public pages: the three legal pages, reachable without a session. */
export function PublicFooter() {
  const t = useTranslations("legal.footer");
  const pathname = usePathname();
  return (
    <footer className="pub-footer">
      <nav aria-label={t("label")}>
        <ul>
          {LEGAL_PAGES.map((page) => (
            <li key={page}>
              <Link href={`/legal/${page}`} aria-current={pathname === `/legal/${page}` ? "page" : undefined}>
                {t(page)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </footer>
  );
}
