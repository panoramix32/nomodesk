"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { useSignOut } from "@/features/auth/useSignOut";
import { useMe } from "@/lib/me";

export const ACCOUNT_PATH = "/account";

/**
 * The account menu at the right of the header (820px and wider): the person's initials open a small disclosure with
 * "my account" and "sign out". It closes on Escape (focus back on the trigger), on a click outside and when the path
 * changes. Below 820px it is hidden and the same two items sit in the "Menu" panel (MobileMenu).
 */
export function AccountMenu() {
  const t = useTranslations("common.accountMenu");
  const me = useMe();
  const pathname = usePathname();
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [openFor, setOpenFor] = useState<string | null>(null);
  const { signOut, pending } = useSignOut();
  // Open only for the path it was opened on, so a navigation closes it without an effect.
  const open = openFor === pathname;

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpenFor(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenFor(null);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!me.data) return null;
  const { fullName, initials, email } = me.data.person;

  return (
    <div className="acct-menu" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="acct-trigger"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpenFor(open ? null : pathname)}
      >
        <span className="me" aria-hidden="true">
          {initials}
        </span>
        <span className="sr-only">{t("trigger", { name: fullName })}</span>
      </button>
      <div id={panelId} className="acct-pop" hidden={!open}>
        <p className="acct-who">
          <span className="acct-name">{fullName}</span>
          {email ? <span className="acct-mail">{email}</span> : null}
        </p>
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
    </div>
  );
}
