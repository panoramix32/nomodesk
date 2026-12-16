"use client";
// The composer: one entry written in one go, with its time, kind, files, a Dropbox link and a new next step. It is used
// inline on the matter page and, after the matter is picked, on the Today screen. The draft lives in this component only, so typing
// re-renders nothing around it; a failed save keeps every field; a second save while one is in flight is refused
// (button, Enter and Ctrl/⌘+Enter all go through one guard). What is typed is also kept in the draft store (drafts.ts), so
// leaving the screen without closing the form does not lose it; the store is emptied only by a save or a discard.
// A save whose answer never arrived is not retried by itself: the timeline is read and the user decides (outcome.ts).
import { isApiError } from "@nomodesk/api-client";
import {
  FIELD_LIMITS,
  PROBLEM_CODES,
  addDays,
  formatDate,
  formatTime,
  type MatterPageResponse,
  type Person,
  type TimelineEvent,
} from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Button, Checkbox, DateInput, Dialog, Field, Select, TextInput } from "@/components/ui";
import { useAnnounce, useToast } from "@/components/shell/Toast";
import { useMatterPage } from "@/features/matter/queries";
import { findCachedStepTitle } from "@/features/today/queries";
import { useMe } from "@/lib/me";
import { usePeopleList } from "@/lib/people";
import { describeProblem } from "@/lib/problems";
import { isSubmitChord } from "@/lib/keyboard";
import {
  draftsOf,
  matterDraftKey,
  todayDraftKey,
  type ComposerSnapshot,
  type MatterHint,
  type SaveAttempt,
} from "./drafts";
import { EntryFields } from "./EntryFields";
import {
  FILE_ACCEPT,
  MAX_FILES,
  MAX_FILE_MB,
  buildCreateRequest,
  checkEntry,
  checkNextStep,
  formatFileSize,
  hasContent,
  refuseFile,
  type EntryDraft,
  type EntryErrorKey,
  type EntryErrors,
  type NextStepDraft,
} from "./form";
import { ClipIcon, LinkFieldIcon } from "./icons";
import { keyFor, type DraftKey } from "./keys";
import { useCreateEvent } from "./mutations";
import { isUnknownOutcome, lookForSavedEntry, snapshotBeforeSave, type Outcome, type SentEntry } from "./outcome";
import { startUploads } from "./uploads";
import { useDueLabel } from "./useDueLabel";
import "./composer.css";

export type { MatterHint };

/** The check of a save with an unknown outcome: under way, or finished with what it found. */
type OutcomeState = { phase: "checking" } | { phase: "done"; result: Outcome };

export interface ComposerProps {
  matterId: string;
  context: "matter" | "today";
  /** The step to tick as done with this entry ("mark the step as done"). */
  completeActionId?: string;
  /** The Athens civil date the API sent; the entry is dated by it. Undefined while it is not known. */
  businessDate: string | undefined;
  matter?: MatterHint;
  onSaved(event: TimelineEvent): void;
  onCancel(): void;
  /** Today screen only: go back to the matter picker. */
  onChangeMatter?: () => void;
  /** Tells the caller whether the form holds something worth asking about (reported when it flips, not per keystroke). */
  onDirtyChange?: (dirty: boolean) => void;
}

/** The two answers that say the key itself is the problem, not the entry. */
function isKeyProblem(error: unknown): boolean {
  return isApiError(error) && (error.code === PROBLEM_CODES.idempotencyKeyInvalid || error.code === PROBLEM_CODES.idempotencyKeyReused);
}

const EMPTY_PEOPLE: readonly Person[] = [];

function without(errors: EntryErrors, key: keyof EntryErrors): EntryErrors {
  const copy = { ...errors };
  delete copy[key];
  return copy;
}

function plannedStep(page: MatterPageResponse | undefined, excludeId: string | undefined) {
  if (!page) return undefined;
  const open = [...page.chains.flatMap((chain) => chain.steps), ...page.standaloneSteps]
    .filter((step) => step.status === "open" && step.dueOn !== null && step.id !== excludeId)
    .sort((a, b) => (a.dueOn ?? "").localeCompare(b.dueOn ?? ""));
  return open[0];
}

export function Composer({
  matterId,
  context,
  completeActionId,
  businessDate,
  matter,
  onSaved,
  onCancel,
  onChangeMatter,
  onDirtyChange,
}: ComposerProps) {
  const t = useTranslations("composer");
  const errorTexts = useTranslations("composer.errors") as unknown as (
    key: EntryErrorKey,
    values?: { max: number },
  ) => string;
  const errors_ = (key: EntryErrorKey) =>
    errorTexts(key, { max: key === "nextTitleTooLong" ? FIELD_LIMITS.stepTitle : FIELD_LIMITS.eventNote });
  const problemTexts = useTranslations("errors.codes") as unknown as ((key: string) => string) & {
    has(key: string): boolean;
  };
  const errorsNs = useTranslations("errors");
  const common = useTranslations("common");
  const queryClient = useQueryClient();
  const toast = useToast();
  const announce = useAnnounce();
  const dueLabel = useDueLabel();
  const me = useMe();
  const pageQuery = useMatterPage(matterId);
  const peopleQuery = usePeopleList();
  const create = useCreateEvent(matterId);
  const page = pageQuery.data;
  const myId = me.data?.person.id ?? "";
  const drafts = draftsOf(queryClient);
  const draftKey = context === "matter" ? matterDraftKey(matterId) : todayDraftKey(matterId, completeActionId);
  // A draft left behind by an earlier mount of this composer (the screen was left, or redrawn, without closing it).
  const owner = me.data?.person.id;
  const [stored] = useState(() => drafts.get<ComposerSnapshot>(draftKey, owner));

  const [draft, setDraft] = useState<EntryDraft>(
    () =>
      stored?.draft ?? {
        note: "",
        date: businessDate ?? "",
        dateText: businessDate ? formatDate(businessDate) : "",
        from: "",
        to: "",
        kind: "note",
        billable: true,
        link: "",
      },
  );
  const [next, setNext] = useState<NextStepDraft>(() => {
    if (stored) return stored.next;
    const date = businessDate ? addDays(businessDate, 1) : "";
    return { title: "", ownerPersonId: "", date, dateText: date ? formatDate(date) : "", isDeadline: false };
  });
  const [authorId, setAuthorId] = useState(stored?.authorId ?? "");
  const [complete, setComplete] = useState(stored?.complete ?? Boolean(completeActionId));
  const [files, setFiles] = useState<File[]>(() => stored?.files ?? []);
  const [restored, setRestored] = useState(stored !== undefined);
  // A save that was sent and has no certain answer; kept with the draft, so a return to the form shows it again.
  const [attempt, setAttempt] = useState<SaveAttempt | null>(stored?.attempt ?? null);
  // The key of the last request sent for this draft, kept with the draft in memory (keys.ts).
  const [sentKey, setSentKey] = useState<DraftKey | null>(stored?.key ?? null);
  const keyRef = useRef<DraftKey | null>(stored?.key ?? null);
  const [outcome, setOutcome] = useState<OutcomeState | null>(stored?.attempt ? { phase: "checking" } : null);
  const [fileNotes, setFileNotes] = useState<string[]>([]);
  const [errors, setErrors] = useState<EntryErrors>({});
  const [errorRound, setErrorRound] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [discardOpen, setDiscardOpen] = useState(false);

  const formRef = useRef<HTMLFormElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const inFlight = useRef(false);
  const discardIntent = useRef<"cancel" | "change">("cancel");
  const dateTouched = useRef(stored?.dateTouched ?? false);
  const nextDateTouched = useRef(stored?.nextDateTouched ?? false);
  /** The entry was saved or discarded: nothing of this form is kept any more. */
  const finished = useRef(false);
  /** The outcome of a save is unknown and the user has not answered yet: nothing is sent. */
  const unknown = useRef(Boolean(stored?.attempt));
  const startupCheck = useRef(stored?.attempt ?? null);
  const idBase = useId();

  useEffect(() => {
    noteRef.current?.focus();
  }, []);

  // The business date may arrive after the form opened: it fills the dates the user has not written yet.
  useEffect(() => {
    if (!businessDate) return;
    if (!dateTouched.current) {
      setDraft((current) =>
        current.date === businessDate
          ? current
          : { ...current, date: businessDate, dateText: formatDate(businessDate) },
      );
    }
    if (!nextDateTouched.current) {
      const tomorrow = addDays(businessDate, 1);
      setNext((current) =>
        current.date === tomorrow ? current : { ...current, date: tomorrow, dateText: formatDate(tomorrow) },
      );
    }
  }, [businessDate]);

  // After a refused submit the first invalid field takes focus.
  useEffect(() => {
    if (errorRound === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errorRound]);

  const people = peopleQuery.data ?? EMPTY_PEOPLE;
  const matterPeople = useMemo(() => new Set((page?.people ?? []).map((person) => person.id)), [page]);
  const authors = useMemo(
    () => people.filter((person) => person.active && (person.kind === "user" || matterPeople.has(person.id))),
    [people, matterPeople],
  );
  const owners = useMemo(() => people.filter((person) => person.active && person.kind === "user"), [people]);
  const planned = plannedStep(page, completeActionId);
  const stepTitle = completeActionId
    ? (findCachedStepTitle(queryClient, completeActionId) ??
      [...(page?.chains.flatMap((chain) => chain.steps) ?? []), ...(page?.standaloneSteps ?? [])].find(
        (step) => step.id === completeActionId,
      )?.title)
    : undefined;

  const code = page?.matter.code ?? matter?.code;
  const headTitle = page?.matter.title ?? matter?.title;
  const headClient = page ? (page.client.shortName ?? page.client.name) : matter?.clientName;

  const dirty = hasContent(draft, next, files.length);
  const archived = page?.matter.status === "archived";
  // While a save is on its way, its outcome is open or the matter is archived, the fields cannot be changed.
  const locked = saving || outcome !== null || archived;
  const foundEvent = outcome?.phase === "done" && outcome.result.status === "found" ? outcome.result.event : null;

  // Every change is kept in the draft store until the entry is saved or discarded.
  useEffect(() => {
    if (finished.current) return;
    const snapshot: ComposerSnapshot = {
      draft,
      next,
      authorId,
      complete,
      files,
      dateTouched: dateTouched.current,
      nextDateTouched: nextDateTouched.current,
      attempt,
      key: sentKey,
    };
    const today =
      context === "today" && matter
        ? { matterId, hint: matter, ...(completeActionId ? { actionId: completeActionId } : {}) }
        : undefined;
    drafts.set(draftKey, snapshot, dirty || attempt !== null, owner, today ? { today } : {});
  }, [
    drafts,
    draftKey,
    draft,
    next,
    authorId,
    complete,
    files,
    dirty,
    attempt,
    sentKey,
    owner,
    context,
    matter,
    matterId,
    completeActionId,
  ]);

  /** Looks for the entry of a save with an unknown outcome and shows what was found. */
  const runCheck = useCallback(
    async (made: SaveAttempt) => {
      const result = await lookForSavedEntry(queryClient, matterId, made.sent, made.known);
      if (unknown.current) setOutcome({ phase: "done", result });
    },
    [queryClient, matterId],
  );

  // Back to a form whose last save had no certain answer: the check runs again at once.
  useEffect(() => {
    const made = startupCheck.current;
    startupCheck.current = null;
    if (made) void runCheck(made);
  }, [runCheck]);

  /** The user threw the draft away, or it was saved: the store forgets it. */
  function settle() {
    finished.current = true;
    keyRef.current = null;
    drafts.clear(draftKey);
  }
  const reportDirty = useRef(onDirtyChange);
  useEffect(() => {
    reportDirty.current = onDirtyChange;
  });
  useEffect(() => {
    reportDirty.current?.(dirty);
  }, [dirty]);
  useEffect(() => () => reportDirty.current?.(false), []);

  function patch(change: Partial<EntryDraft>) {
    if ("date" in change) dateTouched.current = true;
    setDraft((current) => ({ ...current, ...change }));
    // A field that was marked stays marked until the user changes it.
    setErrors((current) => (Object.keys(current).length === 0 ? current : clearEdited(current, change)));
  }

  function clearEdited(current: EntryErrors, change: Partial<EntryDraft>): EntryErrors {
    const copy = { ...current };
    if ("note" in change) delete copy.note;
    if ("date" in change) delete copy.date;
    if ("from" in change) delete copy.from;
    if ("to" in change) delete copy.to;
    if ("link" in change) delete copy.link;
    return copy;
  }

  function onFiles(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const chosen = Array.from(input.files ?? []);
    // The same file can be chosen again later.
    input.value = "";
    const kept = [...files];
    const notes: string[] = [];
    const overflow: string[] = [];
    for (const file of chosen) {
      const refusal = refuseFile(file);
      if (refusal === "type") notes.push(t("files.type", { name: file.name }));
      else if (refusal === "tooLarge") notes.push(t("files.tooLarge", { name: file.name, size: MAX_FILE_MB }));
      else if (kept.length >= MAX_FILES) overflow.push(file.name);
      else kept.push(file);
    }
    if (overflow.length > 0) notes.push(t("files.tooMany", { count: MAX_FILES, names: overflow.join(", ") }));
    setFiles(kept);
    setFileNotes(notes);
  }

  async function submit() {
    // One guard for the button, Enter and Ctrl/⌘+Enter: a second save is two billable entries.
    if (inFlight.current || unknown.current || archived) return;
    const entry = checkEntry(draft, { withLink: true });
    const step = checkNextStep(next);
    if (!entry.ok || !step.ok) {
      setErrors({ ...(entry.ok ? {} : entry.errors), ...(step.ok ? {} : step.errors) });
      setErrorRound((round) => round + 1);
      return;
    }
    setErrors({});
    const request = buildCreateRequest(entry.value, {
      authorPersonId: authorId && authorId !== myId ? authorId : undefined,
      nextStep: step.value ? { ...step.value, ownerPersonId: step.value.ownerPersonId || myId } : null,
      completeActionId: complete ? completeActionId : undefined,
    });
    inFlight.current = true;
    setSaving(true);
    setSaveError(null);
    // What the timeline held before the save, to tell this entry from an older one with the same text.
    const known = await snapshotBeforeSave(queryClient, matterId);
    const sent: SentEntry = { authorPersonId: authorId || myId, occurredOn: request.occurredOn, note: request.note };
    const made: SaveAttempt = { sent, known };
    // One key per draft and request body: the same body again (a lost answer, "not there, save it") sends the same key.
    const keyed = keyFor(keyRef.current, request);
    keyRef.current = keyed;
    setSentKey(keyed);
    // From here until the answer is known, leaving and coming back shows an unknown outcome, never a plain draft.
    setAttempt(made);
    try {
      const answer = await create.mutateAsync({ body: request, idempotencyKey: keyed.key });
      // Saved: from here on the entry exists, and the guard stays shut (the caller closes the form).
      settle();
      const message = code ? t("save.saved", { code }) : t("save.savedPlain");
      toast.show(message);
      announce(message);
      void startUploads(queryClient, answer.event.id, matterId, files);
      onSaved(answer.event);
    } catch (error) {
      inFlight.current = false;
      setSaving(false);
      if (isUnknownOutcome(error)) {
        // No answer, or a server error: the entry may exist. Never send it again blindly.
        unknown.current = true;
        setOutcome({ phase: "checking" });
        void runCheck(made);
      } else {
        setAttempt(null);
        setSaveError(error);
        // A key the server calls reused or invalid must not be sent again: the next save makes a new one.
        if (isKeyProblem(error)) {
          keyRef.current = null;
          setSentKey(null);
        }
      }
    }
  }

  /** "Check again": the entry may have been committed late. */
  function recheck() {
    if (outcome?.phase !== "done" || !attempt) return;
    setOutcome({ phase: "checking" });
    void runCheck(attempt);
  }

  /** "It is there already": the draft goes; a found entry gets the chosen files. */
  function entryExists() {
    const found = foundEvent;
    unknown.current = false;
    settle();
    if (found) {
      const message = code ? t("save.saved", { code }) : t("save.savedPlain");
      toast.show(message);
      announce(message);
      void startUploads(queryClient, found.id, matterId, files);
      onSaved(found);
    } else onCancel();
  }

  /** "It is not there": the same entry is sent again. */
  function entryMissing() {
    if (outcome?.phase !== "done") return;
    unknown.current = false;
    setOutcome(null);
    setAttempt(null);
    void submit();
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit();
  }

  function requestCancel() {
    if (inFlight.current) return;
    if (dirty) {
      discardIntent.current = "cancel";
      setDiscardOpen(true);
    } else {
      settle();
      onCancel();
    }
  }

  function requestChangeMatter() {
    if (inFlight.current) return;
    if (dirty) {
      discardIntent.current = "change";
      setDiscardOpen(true);
    } else {
      settle();
      onChangeMatter?.();
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    // Keys of the discard dialog (a portal) bubble through React to here; only keys inside the form count.
    if (!formRef.current?.contains(event.target as Node)) return;
    if (isSubmitChord(event)) {
      event.preventDefault();
      void submit();
    } else if (event.key === "Escape") {
      requestCancel();
    }
  }

  const failure = saveError ? describeProblem(saveError) : null;
  const failureReason = failure?.codeKey && problemTexts.has(failure.codeKey) ? problemTexts(failure.codeKey) : null;
  const helpId = `${idBase}-filehelp`;
  const doneLabel = stepTitle ? t("head.markDone", { title: stepTitle }) : null;
  const plannedLabel = planned
    ? t("fields.planned", { title: planned.title, due: dueLabel(planned.dueOn, businessDate) })
    : null;

  return (
    // Ctrl/Cmd+Enter and Escape are handled where the keys of the form fields bubble up.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <form className="composer cf" ref={formRef} onSubmit={onSubmit} onKeyDown={onKeyDown} noValidate>
      {restored ? (
        <div role="status" className="cf-draftnote">
          <span>
            {t("draft.restored")}
            {stored && stored.files.length > 0 ? ` ${t("draft.restoredFiles")}` : ""}
          </span>
          <Button variant="link" size="sm" onClick={() => setRestored(false)}>
            {t("draft.dismiss")}
          </Button>
        </div>
      ) : null}
      {archived ? (
        <div role="alert" className="cf-fail">
          <span>{t("draft.archived")}</span>
        </div>
      ) : null}
      {context === "today" ? (
        <div className="cf-ctx">
          <span className="lbl">{t("head.matter")}</span>
          {code ? (
            <Link className="num" href={`/matters/${matterId}`}>
              {code}
            </Link>
          ) : null}
          {headClient ? <b>{headClient}</b> : null}
          {headTitle ? <span className="serif">{headTitle}</span> : null}
          {onChangeMatter ? (
            <Button variant="link" size="sm" onClick={requestChangeMatter}>
              {t("head.change")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {pageQuery.isError && !page ? (
        <div role="alert" className="cf-fail">
          <span>{t("head.failed")}</span>
          <Button variant="link" size="sm" disabled={pageQuery.isFetching} onClick={() => void pageQuery.refetch()}>
            {common("retry")}
          </Button>
        </div>
      ) : null}
      {completeActionId && doneLabel ? (
        <div className="cf-ctx">
          <Checkbox
            label={doneLabel}
            checked={complete}
            disabled={locked}
            onChange={(event) => setComplete(event.target.checked)}
          />
        </div>
      ) : null}

      <EntryFields
        draft={draft}
        errors={errors}
        onChange={patch}
        noteRef={noteRef}
        dateUnknown={!businessDate && draft.date === ""}
        frozen={locked}
      />

      <div className="cf-opts">
        <label className="btn btn-sm cf-file">
          <ClipIcon />
          <span>{t("fields.file")}</span>
          <input
            type="file"
            multiple
            className="sr-only"
            accept={FILE_ACCEPT}
            disabled={locked}
            aria-describedby={helpId}
            onChange={onFiles}
          />
        </label>
        <Field
          className="cf-opt cf-link"
          label={<span className="sr-only">{t("fields.link")}</span>}
          error={errors.link ? errors_(errors.link) : undefined}
        >
          <span className="cf-linkrow">
            <LinkFieldIcon />
            <TextInput
              type="text"
              inputMode="url"
              autoComplete="off"
              placeholder={t("fields.linkPlaceholder")}
              value={draft.link}
              disabled={locked}
              onChange={(event) => patch({ link: event.target.value })}
            />
          </span>
        </Field>
      </div>
      <p className="small muted" id={helpId}>
        {t("fields.fileHelp", { size: MAX_FILE_MB, count: MAX_FILES })}
      </p>
      {files.length > 0 ? (
        <ul className="cf-files">
          {files.map((file, index) => (
            <li key={`${file.name}-${index}`}>
              <span>
                {file.name} <span className="muted">({formatFileSize(file.size)})</span>
              </span>
              <Button
                variant="link"
                size="sm"
                disabled={locked}
                aria-label={t("fields.removeFile", { name: file.name })}
                onClick={() => setFiles((current) => current.filter((_, at) => at !== index))}
              >
                {t("fields.remove")}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {fileNotes.length > 0 ? (
        <div role="alert" className="cf-fail">
          <div>
            {fileNotes.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </div>
          <Button variant="link" size="sm" onClick={() => setFileNotes([])}>
            {t("files.dismiss")}
          </Button>
        </div>
      ) : null}

      <fieldset className="cf-next">
        <legend>{t("fields.next")}</legend>
        {plannedLabel ? <p className="small muted">{plannedLabel}</p> : null}
        <div className="cf-nextrow">
          <Field
            className="cf-nexttitle"
            label={<span className="sr-only">{t("fields.nextTitle")}</span>}
            error={errors.nextTitle ? errors_(errors.nextTitle) : undefined}
          >
            <TextInput
              placeholder={planned ? t("fields.nextTitleExtraPlaceholder") : t("fields.nextTitlePlaceholder")}
              value={next.title}
              disabled={locked}
              onChange={(event) => {
                const title = event.target.value;
                setNext((current) => ({ ...current, title }));
                setErrors((current) => without(current, "nextTitle"));
              }}
            />
          </Field>
          <Field className="cf-opt cf-owner" label={t("fields.nextOwner")}>
            <Select
              value={next.ownerPersonId || myId}
              disabled={locked}
              onChange={(event) => setNext((current) => ({ ...current, ownerPersonId: event.target.value }))}
            >
              {owners.length === 0 && myId ? <option value={myId}>{me.data?.person.fullName}</option> : null}
              {owners.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.fullName}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            className="cf-opt"
            label={t("fields.nextDate")}
            error={errors.nextDate && next.dateText.trim() === "" ? errors_(errors.nextDate) : undefined}
          >
            <DateInput
              value={next.date}
              disabled={locked}
              onValueChange={(iso, text) => {
                nextDateTouched.current = true;
                setNext((current) => ({ ...current, date: iso ?? "", dateText: text }));
                setErrors((current) => without(current, "nextDate"));
              }}
            />
          </Field>
          <Checkbox
            className="cf-billable"
            label={t("fields.nextDeadline")}
            checked={next.isDeadline}
            disabled={locked}
            onChange={(event) => setNext((current) => ({ ...current, isDeadline: event.target.checked }))}
          />
        </div>
      </fieldset>

      {authors.length > 0 ? (
        <div className="cf-opts">
          <Field className="cf-opt" label={t("fields.author")}>
            <Select value={authorId || myId} disabled={locked} onChange={(event) => setAuthorId(event.target.value)}>
              {authors.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.fullName}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      ) : null}
      {peopleQuery.isError ? (
        <div role="alert" className="cf-fail">
          <span>{t("fields.peopleFailed")}</span>
          <Button variant="link" size="sm" disabled={peopleQuery.isFetching} onClick={() => void peopleQuery.refetch()}>
            {common("retry")}
          </Button>
        </div>
      ) : null}

      {saveError ? (
        <div role="alert" className="cf-fail">
          <div>
            <strong>{t("save.failed")}</strong>{" "}
            <span>
              {failureReason ? `${failureReason} ` : ""}
              {t("save.failedKept")}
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

      {outcome ? (
        <div role="alert" className="cf-fail cf-outcome">
          <div>
            <strong>{t("outcome.title")}</strong> <span>{t("outcome.body")}</span>
            <p className="small">
              {outcome.phase === "checking" ? t("outcome.checking") : t(`outcome.${outcome.result.status}`)}
            </p>
            {foundEvent ? (
              <p className="small">
                {t("outcome.foundEntry", {
                  date: formatDate(foundEvent.occurredOn),
                  time:
                    foundEvent.startTime && foundEvent.endTime
                      ? t("outcome.foundTime", {
                          from: formatTime(foundEvent.startTime),
                          to: formatTime(foundEvent.endTime),
                        })
                      : "",
                  author: foundEvent.authorName,
                  note: foundEvent.note,
                  matter: context === "today" && code ? t("outcome.foundMatter", { code }) : "",
                })}
              </p>
            ) : null}
            {files.length > 0 ? (
              <p className="small">{foundEvent ? t("outcome.foundFiles") : t("outcome.filesNotSent")}</p>
            ) : null}
            {context === "today" ? (
              <Link className="small" href={`/matters/${matterId}`}>
                {t("outcome.open")}
              </Link>
            ) : null}
          </div>
          <span className="cf-footbtns">
            <Button
              size="sm"
              variant={outcome.phase === "done" && outcome.result.status === "found" ? "primary" : "secondary"}
              onClick={entryExists}
            >
              {t("outcome.exists")}
            </Button>
            {outcome.phase === "done" &&
            (outcome.result.status === "none" || outcome.result.status === "unreadable") ? (
              <Button size="sm" variant="primary" onClick={recheck}>
                {t("outcome.recheck")}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="secondary"
              aria-disabled={outcome.phase !== "done" || undefined}
              onClick={entryMissing}
            >
              {t("outcome.missing")}
            </Button>
          </span>
        </div>
      ) : null}

      <div className="cf-foot">
        <span className="small muted">{archived || outcome ? "" : t("save.hint")}</span>
        <span className="cf-footbtns">
          <Button size="sm" aria-disabled={saving || undefined} onClick={requestCancel}>
            {t("save.cancel")}
          </Button>
          {archived || outcome ? null : (
            <Button type="submit" variant="primary" size="sm" aria-disabled={saving || undefined}>
              {saving ? t("save.saving") : t("save.submit")}
            </Button>
          )}
        </span>
      </div>

      <Dialog
        open={discardOpen}
        onClose={() => setDiscardOpen(false)}
        title={t("discard.title")}
        footer={
          <>
            <Button onClick={() => setDiscardOpen(false)}>{t("discard.keep")}</Button>
            <Button
              variant="primary"
              onClick={() => {
                setDiscardOpen(false);
                unknown.current = false;
                settle();
                if (onChangeMatter && discardIntent.current === "change") onChangeMatter();
                else onCancel();
              }}
            >
              {t("discard.confirm")}
            </Button>
          </>
        }
      >
        <p>{t("discard.body")}</p>
      </Dialog>
    </form>
  );
}
