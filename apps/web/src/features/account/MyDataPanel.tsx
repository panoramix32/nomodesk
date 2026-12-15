"use client";
// "My data" (privacy.myData) on /account (S-WEB-17, SPEC 11.2): the signed-in person's own profile and own access-log entries
// from GET /me/export, saved as a JSON file through the browser's download. Available to every signed-in person.
import { useTranslations } from "next-intl";
import { useId } from "react";
import { Button } from "@/components/ui";
import { DownloadStatus } from "@/features/privacy/DownloadStatus";
import { myDataFileName } from "@/features/privacy/download";
import { useFileDownload } from "@/features/privacy/useFileDownload";
import { api } from "@/lib/api";

export function MyDataPanel() {
  const t = useTranslations("privacy.myData");
  const titleId = useId();
  const download = useFileDownload(async () => {
    const data = await api.request("meExport");
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    return { blob, fileName: myDataFileName(data.exportedAt) };
  });

  return (
    <section className="acct-section" aria-labelledby={titleId}>
      <h2 id={titleId}>{t("title")}</h2>
      <p className="acct-lead">{t("body")}</p>
      <p className="acct-lead">{t("note")}</p>
      <Button onClick={() => void download.start()} aria-disabled={download.state.status === "busy" || undefined}>
        {t("action")}
      </Button>
      <DownloadStatus state={download.state} texts="myData" />
    </section>
  );
}
