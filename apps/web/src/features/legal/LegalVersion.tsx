"use client";
import { useTranslations } from "next-intl";
import { usePublicConfig } from "@/lib/config";

/**
 * The version line of a legal page. `GET /config` is public (no session). While it loads, and when it fails, nothing is
 * shown: the text of the page never waits for it and never shows an error for it.
 */
export function LegalVersion() {
  const t = useTranslations("legal.info");
  const config = usePublicConfig();
  const version = config.data?.version;
  if (!version) return null;
  return <span>{t("version", { version })}</span>;
}
