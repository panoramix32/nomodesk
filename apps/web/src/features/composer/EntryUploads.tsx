"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useId, useRef } from "react";
import { Button } from "@/components/ui";
import { MAX_FILES, MAX_FILE_MB } from "./form";
import { reasonKey, retryUpload, uploadsOf, useEntryUploads } from "./uploads";

/**
 * The files of an entry that are on their way or did not go up. A failed file says so on the entry itself ("the entry is
 * saved, this file is not") with its own reason and a retry, and stays until it is retried or given up.
 */
export function EntryUploads({ eventId }: { eventId: string }) {
  const t = useTranslations("composer.uploads");
  // Problem codes are data, not literals, so this translator is looked up by a runtime key.
  const reasons = useTranslations("composer.uploads.reasons") as unknown as ((
    key: string,
    values?: { size: number; count: number },
  ) => string) & {
    has(key: string): boolean;
  };
  const queryClient = useQueryClient();
  const items = useEntryUploads(eventId);
  const base = useId();
  const box = useRef<HTMLDivElement>(null);
  if (items.length === 0) return null;

  return (
    <div className="cf-uploads" ref={box} tabIndex={-1}>
      {items.map((item) => {
        if (item.state !== "failed") {
          return (
            <p key={item.id} role="status" className="cf-upload small muted">
              {t("uploading", { name: item.file.name })}
            </p>
          );
        }
        const key = reasonKey(item.code);
        const values = { size: MAX_FILE_MB, count: MAX_FILES };
        const reason = reasons.has(key) ? reasons(key, values) : reasons("generic", values);
        const detailId = `${base}-${item.id}`;
        return (
          <div key={item.id} role="alert" className="cf-fail">
            <strong>{t("failed")}</strong>
            <span id={detailId}>{t("failedDetail", { name: item.file.name, reason })}</span>
            <Button
              variant="link"
              size="sm"
              aria-describedby={detailId}
              onClick={() => {
                // The button goes away while the file is on its way: focus stays on the entry’s file area.
                box.current?.focus();
                void retryUpload(queryClient, item.eventId, item.id);
              }}
            >
              {t("retry")}
            </Button>
            <Button
              variant="link"
              size="sm"
              aria-label={t("skipLabel", { name: item.file.name })}
              onClick={() => uploadsOf(queryClient).remove(item.eventId, item.id)}
            >
              {t("skip")}
            </Button>
          </div>
        );
      })}
    </div>
  );
}
