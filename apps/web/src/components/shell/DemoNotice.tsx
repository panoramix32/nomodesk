"use client";
import { useTranslations } from "next-intl";
import { Notice } from "@/components/ui";
import { usePublicConfig } from "@/lib/config";

/**
 * The demo-environment marker (SPEC §9) on every signed-in page. `GET /config` is its only source: nothing is shown
 * until the flags have loaded, and nothing when `demoMode` is false.
 */
export function DemoNotice() {
  const t = useTranslations("common.demo");
  const config = usePublicConfig();
  if (!config.data?.demoMode) return null;
  return (
    <div className="shell-notices">
      <Notice small>{t("notice")}</Notice>
    </div>
  );
}
