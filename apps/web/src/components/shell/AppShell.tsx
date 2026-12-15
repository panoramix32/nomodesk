"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui";
import { useMe } from "@/lib/me";
import { ENABLED_NAV, NAV_ITEMS, type NavKey } from "@/nav";
import { HeaderEnd } from "./HeaderEnd";
import { Main } from "./Main";
import { ShellNotices } from "./ShellNotices";

export interface AppShellProps {
  children: ReactNode;
  /** Destinations to show; defaults to ENABLED_NAV (tests pass their own). */
  enabled?: readonly NavKey[];
}

function isCurrent(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * The signed-in frame: sticky header with the product mark and the main navigation, then `main`. Below 820px the
 * navigation folds into a "Menu" button that opens it as a list. Only enabled destinations are shown.
 */
export function AppShell({ children, enabled = ENABLED_NAV }: AppShellProps) {
  const t = useTranslations("common");
  const pathname = usePathname();
  const menuId = useId();
  // The practice name from GET /me; while it is pending (or if it failed) the mark stands alone.
  const practiceName = useMe().data?.practice.name;
  const [openFor, setOpenFor] = useState<string | null>(null);
  const items = NAV_ITEMS.filter((item) => enabled.includes(item.key));
  // The menu closes by itself when the path changes: it is open only for the path it was opened on.
  const open = openFor === pathname;

  return (
    <>
      <header className="hdr">
        <div className="hdr-in">
          <Link className="mark" href="/today">
            {t("appName")}
            {practiceName ? (
              <>
                {" "}
                <small className="mark-office" title={practiceName}>
                  {practiceName}
                </small>
              </>
            ) : null}
          </Link>
          {/* Before the navigation it controls, so on a narrow screen the tab order is button, links, account items. */}
          {items.length > 0 ? (
            <Button
              className="menu-btn"
              aria-expanded={open}
              aria-controls={menuId}
              onClick={() => setOpenFor(open ? null : pathname)}
            >
              {t("nav.menu")}
            </Button>
          ) : null}
          {items.length > 0 ? (
            <>
              <nav className="topnav" id={menuId} aria-label={t("nav.label")} data-open={open ? "true" : "false"}>
                <ul>
                  {items.map((item) => (
                    <li key={item.key}>
                      <Link href={item.href} aria-current={isCurrent(pathname, item.href) ? "page" : undefined}>
                        {t(`nav.${item.labelKey}`)}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
              <span className="hdr-sp" />
            </>
          ) : (
            <span className="hdr-sp" />
          )}
          <div className="hdr-end">
            <HeaderEnd />
          </div>
        </div>
      </header>
      <ShellNotices />
      <Main>{children}</Main>
    </>
  );
}
