"use client";
// The sub-navigation of the index: links with aria-current on the current section. On a narrow screen it scrolls inside its
// own container, and the current link is brought into view there without moving the page.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { currentSection, visibleSections } from "./sections";
import { useIsAdmin } from "./useIsAdmin";
import "./settings-shell.css";

export function SettingsNav() {
  const t = useTranslations("settings");
  const pathname = usePathname();
  const admin = useIsAdmin();
  const current = currentSection(pathname);
  const strip = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const list = strip.current;
    const link = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !link) return;
    const left = link.offsetLeft;
    const right = left + link.offsetWidth;
    if (left < list.scrollLeft) list.scrollLeft = left;
    else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth;
  }, [current, admin]);

  return (
    <nav className="set-nav" aria-label={t("nav.label")}>
      <ul ref={strip} className="set-nav-list">
        {visibleSections(admin).map((section) => (
          <li key={section.key}>
            <Link href={section.href} aria-current={current === section.key ? "page" : undefined}>
              {t(`nav.${section.key}`)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
