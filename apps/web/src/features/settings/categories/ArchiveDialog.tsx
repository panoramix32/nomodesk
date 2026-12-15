"use client";
// Asks before a category is archived and says what that means: matters that already have it keep it, new matters cannot
// pick it. Archiving is allowed while active matters hold the category.
import type { Category } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, Dialog } from "@/components/ui";
import { useUpdateCategory } from "./mutations";
import { WriteFailure } from "./WriteFailure";

export interface ArchiveDialogProps {
  category: Category;
  onClose: () => void;
  /** Called after the archive is saved and the list has been read again. */
  onArchived: () => void;
}

export function ArchiveDialog({ category, onClose, onArchived }: ArchiveDialogProps) {
  const t = useTranslations("settings.categories");
  const toast = useToast();
  const update = useUpdateCategory(category.id);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const sending = useRef(false);

  function confirm() {
    if (sending.current) return;
    sending.current = true;
    setFailure(null);
    update.mutate(
      { archived: true },
      {
        onSuccess: () => {
          toast.show(t("archived", { name: category.name }));
          onArchived();
        },
        onError: (error) => {
          sending.current = false;
          setFailure({ error });
        },
      },
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("archiveDialog.title", { name: category.name })}
      footer={
        <>
          <Button onClick={onClose}>{t("archiveDialog.cancel")}</Button>
          <Button variant="primary" aria-busy={update.isPending || undefined} onClick={confirm}>
            {t("archiveDialog.confirm")}
          </Button>
        </>
      }
    >
      <p>{t("archiveDialog.keep")}</p>
      <p>{t("archiveDialog.hide")}</p>
      {failure ? (
        <WriteFailure
          error={failure.error}
          retrying={update.isPending}
          onRetry={confirm}
          onDismiss={() => setFailure(null)}
        />
      ) : null}
    </Dialog>
  );
}
