"use client";
// An entry being corrected, in place: the same fields as the composer (note, date, times, kind, billable) and the entry's
// links, saved with one PATCH (the whole ordered list of links, sent only when it changed). The stored files are listed
// with a control that removes one; that is a write of its own (EntryFilesEditor), not part of Save. The author is not
// changed here. A failed save keeps the form and the text and says so until it is retried or dismissed; a save that got no
// answer is not sent again blindly: the entry is read again and the form says whether it holds the change. Leaving with
// unsaved changes asks first. The changes are kept in the draft store until the entry is saved or the user drops them, so
// leaving the screen does not lose them.
import { formatDate, type TimelineEvent } from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button, Dialog } from "@/components/ui";
import { useAnnounce, useToast } from "@/components/shell/Toast";
import { draftsOf, editDraftKey, type EditSnapshot } from "@/features/composer/drafts";
import { EntryFields } from "@/features/composer/EntryFields";
import {
  buildUpdateRequest,
  checkEntry,
  entryMatchesRequest,
  type EntryDraft,
  type EntryErrors,
} from "@/features/composer/form";
import { appendLink, draftLinksOf, keptLinks, sameLinkList, type LinkDraftItem, type LinkErrorKey } from "@/features/composer/links";
import { invalidateAfterEventWrite } from "@/features/composer/invalidate";
import { useUpdateEvent } from "@/features/composer/mutations";
import { isUnknownOutcome } from "@/features/composer/outcome";
import { EntryUploads } from "@/features/composer/EntryUploads";
import { flattenTimeline, timelineQueryKey, type TimelinePages } from "@/features/matter/queries";
import { EntryFilesEditor } from "./EntryFilesEditor";
import { EntryLinksEditor } from "./EntryLinksEditor";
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

type LostAnswer = "checking" | "saved" | "notSaved" | "unreadable";

/** A key for a link added in this form that no item of the list holds yet. */
function newLinkKey(items: readonly LinkDraftItem[]): string {
  let n = items.length;
  while (items.some((item) => item.key === `n${n}`)) n += 1;
  return `n${n}`;
}

export function EntryEditForm({ event, onDone, onGone }: EntryEditFormProps) {
  const queryClient = useQueryClient();
  const drafts = draftsOf(queryClient);
  const me = useMe();
  const owner = me.data?.person.id;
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
  const [initialLinks] = useState(() => draftLinksOf(event.links));
  const [links, setLinks] = useState<LinkDraftItem[]>(stored?.links ?? initialLinks);
  const [linkError, setLinkError] = useState<LinkErrorKey | null>(null);
  const [lost, setLost] = useState<LostAnswer | null>(null);
  const [errors, setErrors] = useState<EntryErrors>({});
  const [errorRound, setErrorRound] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const linkRef = useRef<HTMLInputElement>(null);
  const sentRef = useRef<ReturnType<typeof buildUpdateRequest> | null>(null);
  const inFlight = useRef(false);
  const finished = useRef(false);
  const kept = keptLinks(links);
  const linksChanged = !sameLinkList(kept, initialLinks);
  const dirty = !sameDraft(draft, initial) || linksChanged || draft.link.trim() !== "";
  const person = me.data?.person;
  const canChange = person !== undefined && (person.isAdmin || person.id === event.authorPersonId);

  useEffect(() => {
    noteRef.current?.focus();
  }, []);
  useEffect(() => {
    if (finished.current) return;
    drafts.set(draftKey, { draft, links } satisfies EditSnapshot, dirty, owner, { matterId: event.matterId });
  }, [drafts, draftKey, draft, links, dirty, owner, event.matterId]);

  function settle() {
    finished.current = true;
    drafts.clear(draftKey);
  }
  useEffect(() => {
    if (errorRound === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errorRound]);

  /** The typed address joins the list when it passes the shared rule; otherwise the field says why. Returns the new list or null. */
  function addPendingLink(): LinkDraftItem[] | null {
    if (draft.link.trim() === "") return links;
    const added = appendLink(links, draft.link, newLinkKey(links));
    if (!added.ok) {
      setLinkError(added.error);
      linkRef.current?.focus();
      return null;
    }
    setLinks(added.items);
    setDraft((current) => ({ ...current, link: "" }));
    setLinkError(null);
    return added.items;
  }

  /** A save with no answer: the entry is read again and the form says whether it already holds the change. */
  async function checkAfterLostAnswer(request: ReturnType<typeof buildUpdateRequest>) {
    setLost("checking");
    const key = timelineQueryKey(event.matterId);
    await queryClient.refetchQueries({ queryKey: key });
    const state = queryClient.getQueryState(key);
    const found = flattenTimeline(queryClient.getQueryData<TimelinePages>(key)).find((candidate) => candidate.id === event.id);
    inFlight.current = false;
    setSaving(false);
    if (state?.status === "error" || !found) setLost("unreadable");
    else if (entryMatchesRequest(found, request)) {
      void invalidateAfterEventWrite(queryClient, event.matterId);
      setLost("saved");
    } else setLost("notSaved");
  }

  async function submit() {
    if (inFlight.current) return;
    const entry = checkEntry(draft, { withLink: false });
    if (!entry.ok) {
      setErrors(entry.errors);
      setErrorRound((round) => round + 1);
      return;
    }
    setErrors({});
    // The address typed but not yet added goes with the list.
    const items = addPendingLink();
    if (!items) return;
    const sentLinks = keptLinks(items);
    const request = buildUpdateRequest(entry.value, sameLinkList(sentLinks, initialLinks) ? undefined : sentLinks);
    sentRef.current = request;
    inFlight.current = true;
    setSaving(true);
    setSaveError(null);
    setLost(null);
    try {
      await update.mutateAsync(request);
      settle();
      toast.show(t("edit.saved"));
      announce(t("edit.saved"));
      onDone();
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        inFlight.current = false;
        setSaving(false);
        // The entry is gone: the changes have nowhere to go. They are dropped, with a line that says so.
        settle();
        onGone?.();
        onDone();
      } else if (isUnknownOutcome(error)) {
        await checkAfterLostAnswer(request);
      } else {
        inFlight.current = false;
        setSaving(false);
        setSaveError(error);
      }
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
  const reason =
    failure?.codeKey && problemTexts.has(failure.codeKey)
      ? problemTexts(failure.codeKey)
      : failure?.status === 403
        ? t("edit.forbiddenReason")
        : failure?.status === 409
          ? t("edit.staleReason")
          : null;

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
      {canChange ? (
        <>
          <EntryLinksEditor
            items={links}
            onItemsChange={(items) => {
              setLinks(items);
              setLinkError(null);
            }}
            pending={draft.link}
            onPendingChange={(text) => {
              setDraft((current) => ({ ...current, link: text }));
              setLinkError(null);
            }}
            onAdd={() => void addPendingLink()}
            error={linkError}
            frozen={saving}
            inputRef={linkRef}
          />
          <EntryFilesEditor matterId={event.matterId} files={event.attachments} />
        </>
      ) : null}
      <EntryUploads eventId={event.id} />
      {lost ? (
        <div role={lost === "checking" || lost === "saved" ? "status" : "alert"} className={lost === "saved" ? "cf-draftnote" : "cf-fail"}>
          <span>
            {lost === "checking"
              ? t("edit.checking")
              : lost === "saved"
                ? t("edit.checkSaved")
                : lost === "notSaved"
                  ? t("edit.checkNotSaved")
                  : t("edit.checkUnreadable")}
          </span>
          {lost === "saved" ? (
            <Button
              variant="link"
              size="sm"
              onClick={() => {
                settle();
                onDone();
              }}
            >
              {t("edit.checkSavedDone")}
            </Button>
          ) : null}
          {lost === "notSaved" || lost === "unreadable" ? (
            <Button variant="link" size="sm" onClick={() => void submit()}>
              {t("edit.checkRetry")}
            </Button>
          ) : null}
        </div>
      ) : null}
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
