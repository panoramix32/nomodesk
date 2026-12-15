"use client";
// Asks before an active matter becomes read-only. A refusal (for example open steps) stays in the dialog until the user
// retries or closes it.
import type { MatterPageResponse } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useRef } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, Dialog } from "@/components/ui";
import { useProblemText } from "../steps/problemText";
import { useArchiveMatter } from "./mutations";

export interface ArchiveDialogProps {
  page: MatterPageResponse;
  onClose: () => void;
}

export function ArchiveDialog({ page, onClose }: ArchiveDialogProps) {
  const t = useTranslations("matter");
  const problems = useProblemText();
  const toast = useToast();
  const archive = useArchiveMatter(page.matter.id);
  const sending = useRef(false);

  function confirm() {
    if (sending.current) return;
    sending.current = true;
    archive.mutate(undefined, {
      onSuccess: () => {
        toast.show(t("actions.archived"));
        onClose();
      },
      onSettled: () => {
        sending.current = false;
      },
    });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("archiveDialog.title")}
      footer={
        <>
          <Button onClick={onClose}>{t("archiveDialog.cancel")}</Button>
          <Button variant="primary" aria-busy={archive.isPending || undefined} onClick={confirm}>
            {t("archiveDialog.confirm")}
          </Button>
        </>
      }
    >
      <p>{t("archiveDialog.body", { code: page.matter.code })}</p>
      {archive.isError ? (
        <div className="mt-fail" role="alert">
          <span>
            {t("actions.archiveFailed")} {problems.ofError(archive.error, "")}
          </span>
          <Button variant="link" size="sm" disabled={archive.isPending} onClick={confirm}>
            {t("actions.retry")}
          </Button>
          <Button variant="link" size="sm" onClick={() => archive.reset()}>
            {t("actions.dismiss")}
          </Button>
        </div>
      ) : null}
    </Dialog>
  );
}
