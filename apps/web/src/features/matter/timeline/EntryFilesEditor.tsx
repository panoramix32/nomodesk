"use client";
// The stored files of an entry in its edit form, each with a control that removes it. A removal cannot be undone, so it asks
// first and names the file. It sends one request per confirmation; a failure leaves the file listed with the reason and an
// explicit retry (nothing is sent again by itself). A file that is already gone (404) counts as removed.
import { type Attachment } from "@nomodesk/shared";
import { isApiError } from "@nomodesk/api-client";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button, Dialog } from "@/components/ui";
import { useAnnounce } from "@/components/shell/Toast";
import { formatFileSize } from "@/features/composer/form";
import { ClipIcon } from "@/features/composer/icons";
import { useRemoveAttachment } from "@/features/composer/mutations";
import { describeProblem } from "@/lib/problems";

export interface EntryFilesEditorProps {
  matterId: string;
  files: readonly Pick<Attachment, "id" | "fileName" | "sizeBytes">[];
}

type Failure = { file: { id: string; fileName: string }; reason: "forbidden" | "unreachable" | "generic"; requestId: string };

export function EntryFilesEditor({ matterId, files }: EntryFilesEditorProps) {
  const t = useTranslations("composer.entryFiles");
  const errorsNs = useTranslations("errors");
  const announce = useAnnounce();
  const remove = useRemoveAttachment(matterId);
  const region = useRef<HTMLFieldSetElement>(null);
  const busy = useRef(false);
  const [asking, setAsking] = useState<{ id: string; fileName: string } | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const focusAfter = useRef<{ id: string; index: number } | null>(null);
  const [round, setRound] = useState(0);

  // After a removal focus goes to the next remove control (the one that took its place, or the last), else to the region.
  // The list is redrawn a moment after the request answers: focus waits until the removed file has left it.
  useEffect(() => {
    const wanted = focusAfter.current;
    if (!wanted || files.some((file) => file.id === wanted.id)) return;
    const buttons = region.current?.querySelectorAll<HTMLElement>("[data-file-remove]") ?? [];
    (buttons[Math.min(wanted.index, buttons.length - 1)] ?? region.current)?.focus();
    focusAfter.current = null;
  }, [files, round]);

  async function removeFile(file: { id: string; fileName: string }) {
    if (busy.current) return;
    busy.current = true;
    setWorking(file.fileName);
    setFailure(null);
    const index = files.findIndex((candidate) => candidate.id === file.id);
    try {
      await remove.mutateAsync(file.id);
      announce(t("removed", { name: file.fileName }));
      focusAfter.current = { id: file.id, index: Math.max(index, 0) };
      setRound((n) => n + 1);
    } catch (error) {
      const problem = describeProblem(error);
      const reason = isApiError(error) && error.status === 403 ? "forbidden" : problem.status === 0 ? "unreachable" : "generic";
      setFailure({ file, reason, requestId: problem.requestId });
    } finally {
      busy.current = false;
      setWorking(null);
    }
  }

  return (
    <fieldset className="cf-files-edit" ref={region} tabIndex={-1}>
      <legend>{t("legend")}</legend>
      {files.length === 0 ? <p className="small muted">{t("none")}</p> : null}
      {files.length > 0 ? (
        <ul className="cf-filelist">
          {files.map((file) => (
            <li key={file.id} className="cf-filerow">
              <span className="cf-fileicon">
                <ClipIcon />
              </span>
              <span className="cf-filename">
                {file.fileName} <span className="mt-size">({formatFileSize(file.sizeBytes)})</span>
              </span>
              <Button
                variant="link"
                size="sm"
                data-file-remove=""
                aria-label={t("removeLabel", { name: file.fileName })}
                aria-disabled={working !== null || undefined}
                onClick={() => {
                  if (working === null) setAsking({ id: file.id, fileName: file.fileName });
                }}
              >
                {t("remove")}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {working ? (
        <p role="status" className="small muted">
          {t("removing", { name: working })}
        </p>
      ) : null}
      {failure ? (
        <div role="alert" className="cf-fail">
          <div>
            <strong>{t("failed")}</strong>{" "}
            <span>{t("failedDetail", { name: failure.file.fileName, reason: t(`reasons.${failure.reason}`) })}</span>
            {failure.requestId ? <div className="small">{errorsNs("requestId", { id: failure.requestId })}</div> : null}
          </div>
          {failure.reason !== "forbidden" ? (
            <Button
              variant="link"
              size="sm"
              aria-label={t("retryLabel", { name: failure.file.fileName })}
              aria-disabled={working !== null || undefined}
              onClick={() => void removeFile(failure.file)}
            >
              {t("retry")}
            </Button>
          ) : null}
          <Button variant="link" size="sm" onClick={() => setFailure(null)}>
            {t("dismiss")}
          </Button>
        </div>
      ) : null}
      <Dialog
        open={asking !== null}
        onClose={() => setAsking(null)}
        title={t("dialogTitle")}
        footer={
          <>
            <Button onClick={() => setAsking(null)}>{t("cancel")}</Button>
            <Button
              variant="primary"
              onClick={() => {
                const file = asking;
                setAsking(null);
                if (file) void removeFile(file);
              }}
            >
              {t("confirm")}
            </Button>
          </>
        }
      >
        <p>{asking ? t("dialogBody", { name: asking.fileName }) : null}</p>
      </Dialog>
    </fieldset>
  );
}
