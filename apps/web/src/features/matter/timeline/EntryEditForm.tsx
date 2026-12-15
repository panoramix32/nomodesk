"use client";
// An entry being corrected, in place: the same fields as the composer (note, date, times, kind, billable), saved with
// PATCH. The author and the files are not changed here. A failed save keeps the form and the text and says so until it
// is retried or dismissed; leaving with unsaved changes asks first. The changes are kept in the draft store until the entry
// is saved or the user drops them, so leaving the screen does not lose them.
import { formatDate, type TimelineEvent } from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button, Dialog } from "@/components/ui";
import { useAnnounce, useToast } from "@/components/shell/Toast";
import { draftsOf, editDraftKey, type EditSnapshot } from "@/features/composer/drafts";
import { EntryFields } from "@/features/composer/EntryFields";
import { buildUpdateRequest, checkEntry, type EntryDraft, type EntryErrors } from "@/features/composer/form";
import { useUpdateEvent } from "@/features/composer/mutations";
import { isSubmitChord } from "@/lib/keyboard";
import { useMe } from "@/lib/me";
import { isApiError } from "@nomodesk/api-client";
import { describeProblem } from "@/lib/problems";

export interface EntryEditFormProps {
  event: TimelineEvent;
  onDone: () => void;
  /** The entry no longer exists (the save found nothing): the caller says so, the form is closed. */
  onGone?: () => void;
}

function draftOf(event: TimelineEvent): EntryDraft {
  return {
    note: event.note,
    date: event.occurredOn,
    dateText: formatDate(event.occurredOn),
    from: event.startTime ?? "",
    to: event.endTime ?? "",
    kind: event.kind,
    billable: event.billable,
    link: "",
  };
}

const sameDraft = (a: EntryDraft, b: EntryDraft): boolean =>
  a.note === b.note &&
  a.date === b.date &&
  a.from === b.from &&
  a.to === b.to &&
  a.kind === b.kind &&
  a.billable === b.billable;

export function EntryEditForm({ event, onDone, onGone }: EntryEditFormProps) {
  const queryClient = useQueryClient();
  const drafts = draftsOf(queryClient);
  const owner = useMe().data?.person.id;
  const draftKey = editDraftKey(event.id);
  const t = useTranslations("composer");
  const problemTexts = useTranslations("errors.codes") as unknown as ((key: string) => string) & {
    has(key: string): boolean;
  };
  const errorsNs = useTranslations("errors");
  const toast = useToast();
  const announce = useAnnounce();
  const update = useUpdateEvent(event.matterId, event.id);
  const [initial] = useState(() => draftOf(event));
  const [stored] = useState(() => drafts.get<EditSnapshot>(draftKey, owner));
  const [draft, setDraft] = useState<EntryDraft>(stored?.draft ?? initial);
  const [restored, setRestored] = useState(stored !== undefined);
  const [errors, setErrors] = useState<EntryErrors>({});
  const [errorRound, setErrorRound] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const inFlight = useRef(false);
  const finished = useRef(false);
  const dirty = !sameDraft(draft, initial);

  useEffect(() => {
    noteRef.current?.focus();
  }, []);
  useEffect(() => {
    if (finished.current) return;
    drafts.set(draftKey, { draft } satisfies EditSnapshot, dirty, owner, { matterId: event.matterId });
  }, [drafts, draftKey, draft, dirty, owner, event.matterId]);

  function settle() {
    finished.current = true;
    drafts.clear(draftKey);
  }
  useEffect(() => {
    if (errorRound === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errorRound]);

  async function submit() {
    if (inFlight.current) return;
    const entry = checkEntry(draft, { withLink: false });
    if (!entry.ok) {
      setErrors(entry.errors);
      setErrorRound((round) => round + 1);
      return;
    }
    setErrors({});
    inFlight.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      await update.mutateAsync(buildUpdateRequest(entry.value));
      settle();
      toast.show(t("edit.saved"));
      announce(t("edit.saved"));
      onDone();
    } catch (error) {
      inFlight.current = false;
      setSaving(false);
      if (isApiError(error) && error.status === 404) {
        // The entry is gone: the changes have nowhere to go. They are dropped, with a line that says so.
        settle();
        onGone?.();
        onDone();
      } else setSaveError(error);
    }
  }

  function requestCancel() {
    if (inFlight.current) return;
    if (!dirty) {
      settle();
      onDone();
    } else setDiscardOpen(true);
  }

  function onKeyDown(keyEvent: KeyboardEvent<HTMLFormElement>) {
    if (!formRef.current?.contains(keyEvent.target as Node)) return;
    if (isSubmitChord(keyEvent)) {
      keyEvent.preventDefault();
      void submit();
    } else if (keyEvent.key === "Escape") {
      requestCancel();
    }
  }

  const failure = saveError ? describeProblem(saveError) : null;
  const reason = failure?.codeKey && problemTexts.has(failure.codeKey) ? problemTexts(failure.codeKey) : null;

  return (
    // Ctrl/Cmd+Enter and Escape are handled where the keys of the form fields bubble up.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <form
      ref={formRef}
      className="cf cf-edit"
      noValidate
      aria-label={t("edit.title")}
      onSubmit={(submitEvent: FormEvent<HTMLFormElement>) => {
        submitEvent.preventDefault();
        void submit();
      }}
      onKeyDown={onKeyDown}
    >
      {restored ? (
        <div role="status" className="cf-draftnote">
          <span>{t("draft.restored")}</span>
          <Button variant="link" size="sm" onClick={() => setRestored(false)}>
            {t("draft.dismiss")}
          </Button>
        </div>
      ) : null}
      <EntryFields
        frozen={saving}
        draft={draft}
        errors={errors}
        noteRef={noteRef}
        onChange={(change) => {
          setDraft((current) => ({ ...current, ...change }));
          setErrors({});
        }}
      />
      {saveError ? (
        <div role="alert" className="cf-fail">
          <div>
            <strong>{t("edit.failed")}</strong>{" "}
            <span>
              {reason ? `${reason} ` : ""}
              {t("edit.failedKept")}
            </span>
            {failure?.requestId ? (
              <div className="small">{errorsNs("requestId", { id: failure.requestId })}</div>
            ) : null}
          </div>
          <Button variant="link" size="sm" onClick={() => setSaveError(null)}>
            {t("save.dismissFailure")}
          </Button>
        </div>
      ) : null}
      <div className="cf-foot">
        <span className="small muted">{t("save.hint")}</span>
        <span className="cf-footbtns">
          <Button size="sm" aria-disabled={saving || undefined} onClick={requestCancel}>
            {t("edit.cancel")}
          </Button>
          <Button type="submit" variant="primary" size="sm" aria-disabled={saving || undefined}>
            {saving ? t("edit.saving") : t("edit.save")}
          </Button>
        </span>
      </div>
      <Dialog
        open={discardOpen}
        onClose={() => setDiscardOpen(false)}
        title={t("discard.editTitle")}
        footer={
          <>
            <Button onClick={() => setDiscardOpen(false)}>{t("discard.keep")}</Button>
            <Button
              variant="primary"
              onClick={() => {
                setDiscardOpen(false);
                settle();
                onDone();
              }}
            >
              {t("discard.confirm")}
            </Button>
          </>
        }
      >
        <p>{t("discard.editBody")}</p>
      </Dialog>
    </form>
  );
}
