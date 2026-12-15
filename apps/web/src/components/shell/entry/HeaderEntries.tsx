"use client";
// The two entry points of the header (S-WEB-5, S-WEB-4): the field-like button that opens the lookup, and the link
// "new entry", which leads to the Today screen with the matter picker open. Below 820px the button takes a row of its own and the
// link shrinks to its icon (the accessible name stays).
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Kbd } from "@/components/ui";
import { PenIcon, SearchIcon } from "./icons";
import { useLookupControl } from "./LookupHost";
import "./entry.css";

export const NEW_ENTRY_HREF = "/today?log=1";

export function LookupButton() {
  const t = useTranslations("lookup");
  const lookup = useLookupControl();
  return (
    <button
      type="button"
      className="hsearch"
      aria-haspopup="dialog"
      aria-keyshortcuts="/ Control+K Meta+K"
      onClick={(event) => lookup.open(event.currentTarget)}
    >
      <SearchIcon />
      <span className="hsearch-label">{t("trigger")}</span>
      <span aria-hidden="true">
        <Kbd>/</Kbd>
      </span>
    </button>
  );
}

export function NewEntryLink() {
  const t = useTranslations("lookup");
  return (
    <Link className="btn btn-primary newbtn" href={NEW_ENTRY_HREF} aria-label={t("newEntry")}>
      <PenIcon />
      <span className="nl">{t("newEntry")}</span>
    </Link>
  );
}

export function HeaderEntries() {
  return (
    <>
      <LookupButton />
      <NewEntryLink />
    </>
  );
}
