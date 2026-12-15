"use client";
// Delete: the entry is named (date, kind, the start of its note, its files and links) before anything is sent. A
// failed delete keeps the dialog open with the reason until it is retried or closed.
import { formatDate, type TimelineEvent } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button, Dialog } from "@/components/ui";
import { useAnnounce, useToast } from "@/components/shell/Toast";
import { useDeleteEvent } from "@/features/composer/mutations";
import { describeProblem } from "@/lib/problems";

const NOTE_EXCERPT = 140;

export interface DeleteEntryDialogProps {
  event: TimelineEvent;
  open: boolean;
  onClose: () => void;
  /** The entry is gone. */
  onDeleted: () => void;
}

export function DeleteEntryDialog({ event, open, onClose, onDeleted }: DeleteEntryDialogProps) {
  const t = useTranslations("composer");
  const kinds = useTranslations("timeline.kind");
  const problemTexts = useTranslations("errors.codes") as unknown as ((key: string) => string) & {
    has(key: string): boolean;
  };
  const errorsNs = useTranslations("errors");
  const toast = useToast();
  const announce = useAnnounce();
  const remove = useDeleteEvent(event.matterId, event.id);
  const inFlight = useRef(false);
  const [error, setError] = useState<unknown>(null);
  const [deleting, setDeleting] = useState(false);

  async function confirm() {
    if (inFlight.current) return;
    inFlight.current = true;
    setDeleting(true);
    setError(null);
    try {
      await remove.mutateAsync();
      toast.show(t("delete.done"));
      announce(t("delete.done"));
      onDeleted();
    } catch (failure) {
      setError(failure);
    } finally {
      inFlight.current = false;
      setDeleting(false);
    }
  }

  const close = () => {
    if (!inFlight.current) onClose();
  };

  const note = event.note.length > NOTE_EXCERPT ? `${event.note.slice(0, NOTE_EXCERPT)}…` : event.note;
  const failure = error ? describeProblem(error) : null;
  const reason = failure?.codeKey && problemTexts.has(failure.codeKey) ? problemTexts(failure.codeKey) : null;

  return (
    <Dialog
      open={open}
      onClose={close}
      title={t("delete.title")}
      footer={
        <>
          <Button onClick={close} aria-disabled={deleting || undefined}>
            {t("delete.cancel")}
          </Button>
          <Button variant="primary" aria-disabled={deleting || undefined} onClick={() => void confirm()}>
            {deleting ? t("delete.deleting") : t("delete.confirm")}
          </Button>
        </>
      }
    >
      <p>{t("delete.body", { date: formatDate(event.occurredOn), kind: kinds(event.kind), note })}</p>
      {event.attachments.length > 0 ? (
        <p>{t("delete.files", { names: event.attachments.map((file) => file.fileName).join(", ") })}</p>
      ) : null}
      {event.links.length > 0 ? <p>{t("delete.links")}</p> : null}
      <p className="small muted">{t("delete.cannotUndo")}</p>
      {error ? (
        <div role="alert" className="cf-fail">
          <strong>{t("delete.failed")}</strong> <span>{reason ?? ""}</span>
          {failure?.requestId ? (
            <span className="small">{errorsNs("requestId", { id: failure.requestId })}</span>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}
