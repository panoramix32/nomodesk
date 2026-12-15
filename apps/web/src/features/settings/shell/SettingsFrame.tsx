"use client";
// The frame of every section of the index: the page head with the sub-navigation, then the section itself.
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { SettingsNav } from "./SettingsNav";

export function SettingsFrame({ children }: { children: ReactNode }) {
  const t = useTranslations("settings");
  return (
    <>
      <div className="ph set-head">
        <div>
          <div className="kicker">{t("kicker")}</div>
          <h1>{t("title")}</h1>
        </div>
        <SettingsNav />
      </div>
      {children}
    </>
  );
}
