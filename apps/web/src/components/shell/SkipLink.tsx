"use client";
import { useTranslations } from "next-intl";
import type { MouseEvent } from "react";

/** The first tab stop of every page: jumps to `main` and moves focus there (a bare #main anchor does not always focus). */
export function SkipLink() {
  const t = useTranslations("common");
  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    const main = document.getElementById("main");
    if (!main) return;
    event.preventDefault();
    main.focus();
    main.scrollIntoView?.({ block: "start" });
  }
  return (
    <a className="skip" href="#main" onClick={onClick}>
      {t("skipToContent")}
    </a>
  );
}
