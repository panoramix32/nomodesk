"use client";
import { useTranslations } from "next-intl";
import type { DownloadState } from "./useFileDownload";
import styles from "./privacy.module.css";

type CodeTexts = ((key: string) => string) & { has(key: string): boolean };

export interface DownloadStatusProps {
  state: DownloadState;
  /** Which texts of the privacy catalogue: the client export or the person's own data. */
  texts: "export" | "myData";
}

/**
 * The line under a download button. Progress and the start of the download are polite; a refusal is an alert with
 * the catalogue text of its code and the request id. The region is always present so that its first message is read.
 */
export function DownloadStatus({ state, texts }: DownloadStatusProps) {
  const t = useTranslations("privacy");
  const codes = useTranslations("errors.codes") as unknown as CodeTexts;
  const errorsNs = useTranslations("errors");

  if (state.status !== "failed") {
    const text = state.status === "busy" ? t(`${texts}.busy`) : state.status === "started" ? t(`${texts}.started`) : "";
    return (
      <p role="status" className={styles.status}>
        {text}
      </p>
    );
  }

  const { failure } = state;
  let reason: string;
  let requestId = "";
  if (failure.kind === "rateLimited") reason = texts === "export" ? t("export.rateLimited") : codes("rate_limited");
  else if (failure.kind === "incomplete") reason = texts === "export" ? t("export.incomplete") : "";
  else if (failure.kind === "unsupported") reason = t(`${texts}.unsupported`);
  else {
    reason = codes.has(failure.codeKey) ? codes(failure.codeKey) : "";
    requestId = failure.requestId;
  }
  return (
    <div role="alert" className={styles.failure}>
      <strong>{t(`${texts}.failed`)}</strong> {reason ? <span>{reason}</span> : null}
      {requestId ? <span className={styles.requestId}>{errorsNs("requestId", { id: requestId })}</span> : null}
    </div>
  );
}
