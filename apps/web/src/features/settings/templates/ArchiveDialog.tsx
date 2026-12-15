"use client";
// Asks before a template is archived and says what that means: matters already opened from it keep their steps, new matters
// no longer offer it. An archived template is not edited or restored in this version.
import type { Template } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, Dialog } from "@/components/ui";
import { Failure } from "./Failure";
import { useArchiveTemplate } from "./mutations";

export interface ArchiveDialogProps {
  template: Template;
  onClose: () => void;
  /** Called after the archive is saved and the list has been read again. */
  onArchived: () => void;
}

export function ArchiveDialog({ template, onClose, onArchived }: ArchiveDialogProps) {
  const t = useTranslations("settingsTemplates.archiveDialog");
  const toast = useToast();
  const archive = useArchiveTemplate(template.id);
  const [failed, setFailed] = useState<unknown>(null);
  const sending = useRef(false);

  function confirm() {
    if (sending.current) return;
    sending.current = true;
    setFailed(null);
    archive.mutate(undefined, {
      onSuccess: () => {
        toast.show(t("done", { name: template.name }));
        onArchived();
      },
      onError: (error) => {
        sending.current = false;
        setFailed(error);
      },
    });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("title", { name: template.name })}
      footer={
        <>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button variant="primary" aria-busy={archive.isPending || undefined} onClick={confirm}>
            {t("confirm")}
          </Button>
        </>
      }
    >
      <p>{t("keep")}</p>
      <p>{t("hide")}</p>
      {failed ? <Failure what="archive" error={failed} retrying={archive.isPending} onRetry={confirm} onDismiss={() => setFailed(null)} /> : null}
    </Dialog>
  );
}
