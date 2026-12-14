"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useSignOut } from "@/features/auth/useSignOut";
import { useMe } from "@/lib/me";
import { ACCOUNT_PATH } from "./AccountMenu";

/**
 * The account part of the "Menu" panel below 820px (SPEC §4.8): who is signed in, "my account" and "sign out", under the
 * navigation links. AppShell's "Menu" button opens the navigation; the stylesheet shows this block only while the
 * navigation is open on a narrow screen (`.topnav[data-open="true"] ~ .hdr-end .mmenu`), so it follows the same button.
 */
export function MobileMenu() {
  const t = useTranslations("common.accountMenu");
  const me = useMe();
  const pathname = usePathname();
  const { signOut, pending } = useSignOut();
  if (!me.data) return null;
  return (
    <div className="mmenu">
      <p className="mmenu-who">{me.data.person.fullName}</p>
      <ul>
        <li>
          <Link href={ACCOUNT_PATH} aria-current={pathname === ACCOUNT_PATH ? "page" : undefined}>
            {t("myAccount")}
          </Link>
        </li>
        <li>
          <button type="button" onClick={() => void signOut()} aria-disabled={pending || undefined}>
            {t("signOut")}
          </button>
        </li>
      </ul>
    </div>
  );
}
