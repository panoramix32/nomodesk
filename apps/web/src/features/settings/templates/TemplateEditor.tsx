"use client";
// The editor of one template (S-WEB-16b), for a new template and for a stored one. The template is a draft in the browser until
// "save": the whole template is sent in one request (create or replace). Rules it keeps:
//  - what was typed is never lost: every failure leaves the draft as it is, and a refused save stays on screen with its
//    reason until it is retried or dismissed;
//  - offsets, limits (30 steps, 5 named dates) and the text rules are checked with the shared schema before anything is sent;
//  - a colleague's change is never overwritten silently: before a replace the list is read again, and a template that is not
//    what the editor started from stops the save and offers the stored version or an explicit replacement;
//  - editing a reviewed template says that the review mark goes when the steps or dates change, and asks before saving;
//  - a create is never repeated by itself after an outcome nobody knows;
//  - leaving with unsaved changes asks first (links and reload; the Back button of the browser is the one way out that cannot be held back);
//  - two presses send one request.
import { FIELD_LIMITS, normalizeGreek, type Category, type Template } from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, Dialog, Field, Notice, Select, TextInput } from "@/components/ui";
import { useProblemText } from "@/features/new-client/useProblemText";
import { useUnsavedGuard } from "@/features/matter/steps/useUnsavedGuard";
import {
  MAX_ANCHORS,
  MAX_STEPS,
  addAnchor,
  addStep,
  changedBehindOurBack,
  draftFromTemplate,
  emptyDraft,
  isDirty,
  moveStep,
  removeAnchor,
  removeStep,
  requestOf,
  restoreStep,
  stepsChanged,
  updateAnchor,
  updateStep,
  type RemovedStep,
  type TemplateDraft,
} from "./draft";
import { ConflictPanel, Failure, UnknownOutcome, type Check } from "./Failure";
import { fetchFreshTemplates, useCreateTemplate, useSaveTemplate } from "./mutations";
import { classifyWriteError, validateRequest, type FieldErrors, type FieldProblem } from "./problem";
import { StepFields, type OwnerOption } from "./StepFields";

export interface TemplateEditorProps {
  /** The stored template being edited; null for a new one. */
  template: Template | null;
  /** The template as the list holds it now: undefined when it is no longer there (archived by a colleague). */
  live: Template | undefined;
  categories: readonly Category[];
  owners: readonly OwnerOption[];
  peopleFailed: boolean;
  onRetryPeople: () => void;
  /** The editor is done: `saved`, or `closed` without saving. */
  onClose: (outcome: "saved" | "closed") => void;
}

type Failed =
  | { kind: "refused"; error: unknown }
  | { kind: "unknown"; check: Check }
  | null;

type FocusRequest =
  | { kind: "title"; key: string }
  | { kind: "move"; key: string; direction: -1 | 1 }
  | { kind: "undo" }
  | { kind: "add" }
  | { kind: "anchor"; key: string }
  | { kind: "errors" }
  | { kind: "conflict" };

const NAME_MAX = FIELD_LIMITS.templateName;
const LABEL_MAX = FIELD_LIMITS.anchorLabel;

export function TemplateEditor({ template, live, categories, owners, peopleFailed, onRetryPeople, onClose }: TemplateEditorProps) {
  const t = useTranslations("settingsTemplates.editor");
  const te = useTranslations("settingsTemplates.errors");
  const problems = useProblemText();
  const toast = useToast();
  const queryClient = useQueryClient();
  const create = useCreateTemplate();
  const replace = useSaveTemplate(template?.id ?? "");

  // What the editor started from (for "changed") and the stored template that the next save would replace.
  const [original, setOriginal] = useState<TemplateDraft>(() => (template ? draftFromTemplate(template) : emptyDraft()));
  const [draft, setDraft] = useState<TemplateDraft>(original);
  const [base, setBase] = useState<Template | null>(template);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState<Failed>(null);
  const [removed, setRemoved] = useState<RemovedStep[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [limit, setLimit] = useState<"steps" | "anchors" | null>(null);
  const [blocked, setBlocked] = useState<{ key: string; steps: number[] } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  // Counts the saves that a colleague's change stopped, so the panel is focused again when it is already shown.
  const [, setConflictShown] = useState(0);
  const [confirmLoad, setConfirmLoad] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const sending = useRef(false);
  const focusRequest = useRef<FocusRequest | null>(null);
  const root = useRef<HTMLFormElement>(null);

  const pending = create.isPending || replace.isPending;
  const dirty = isDirty(draft, original);
  const guard = useUnsavedGuard(dirty);

  // A colleague's save (or archive) of the template this editor started from, seen on the list.
  const gone = template !== null && live === undefined;
  const stale = template !== null && live !== undefined && base !== null && !pending && changedBehindOurBack(live, base);
  // The review mark and the steps that a save would replace are the stored ones: the list as it is now, else what the editor started from.
  const stored = live ?? base;
  const storedDraft = useMemo(() => (stored ? draftFromTemplate(stored) : null), [stored]);
  const clearsMark = stored !== null && stored.reviewedAt !== null && storedDraft !== null && stepsChanged(draft, storedDraft);

  // Opening the editor puts the cursor in the name field.
  useEffect(() => {
    root.current?.querySelector<HTMLElement>("[data-ctl='name']")?.focus();
  }, []);

  // Moves focus where the last action wanted it, after the commit that made the target exist.
  useEffect(() => {
    const request = focusRequest.current;
    const form = root.current;
    if (!request || !form) return;
    const find = (selector: string) => form.querySelector<HTMLElement>(selector);
    if (request.kind === "conflict") {
      // The panel appears with the next render of the list; the request waits until it is there.
      const panel = find("[data-conflict]");
      if (!panel) return;
      focusRequest.current = null;
      panel.focus();
      panel.scrollIntoView?.({ block: "center" });
      return;
    }
    focusRequest.current = null;
    if (request.kind === "title") find(`[data-step-key='${request.key}'] [data-ctl='title']`)?.focus();
    else if (request.kind === "undo") find("[data-ctl='undo']")?.focus();
    else if (request.kind === "add") find("[data-ctl='add-step']")?.focus();
    else if (request.kind === "anchor") find(`[data-anchor-key='${request.key}'] input`)?.focus();
    else if (request.kind === "errors") find("[aria-invalid='true']")?.focus();
    else {
      const wanted = request.direction === -1 ? "up" : "down";
      const other = request.direction === -1 ? "down" : "up";
      const first = find(`[data-step-key='${request.key}'] [data-ctl='${wanted}']`) as HTMLButtonElement | null;
      (first && !first.disabled ? first : find(`[data-step-key='${request.key}'] [data-ctl='${other}']`))?.focus();
    }
  });

  function problemText(path: string, problem: FieldProblem): string {
    const stepField = /^steps\.\d+\.(\w+)$/.exec(path)?.[1];
    switch (problem) {
      case "required":
        return path === "categoryId" ? te("categoryRequired") : te("required");
      case "tooLong":
        return te("tooLong", {
          max: path === "name" ? NAME_MAX : stepField === "howNote" ? FIELD_LIMITS.stepHowNote : stepField === "title" ? FIELD_LIMITS.stepTitle : LABEL_MAX,
        });
      case "tooMany":
        return path === "steps" ? te("tooManySteps", { max: MAX_STEPS }) : te("tooManyAnchors", { max: MAX_ANCHORS });
      case "offset":
        return te("offset", { max: 3650 });
      case "anchorUnnamed":
        return te("anchorUnnamed");
      case "control-character":
        return te("controlCharacter");
      case "encoding":
        return te("encoding");
      case "template.duplicate-anchor":
        return te("duplicateAnchor");
      case "template.unknown-anchor":
        return te("unknownAnchor");
      case "template.owner-required":
        return te("ownerRequired");
      case "template.duplicate-name":
      case "person.unknown":
      case "category.archived":
        return problems.ofCode(problem) ?? te("invalid");
      default:
        return problems.ofCode("validation.failed") ?? te("invalid");
    }
  }

  const errorOf = (path: string): string | undefined => {
    const problem = errors[path];
    return problem === undefined ? undefined : problemText(path, problem);
  };
  const clearError = (path: string) =>
    setErrors((current) => {
      if (current[path] === undefined) return current;
      const { [path]: _gone, ...rest } = current;
      return rest;
    });

  function show(next: FieldErrors) {
    setErrors(next);
    focusRequest.current = { kind: "errors" };
    const count = Object.keys(next).length;
    setAnnouncement(te("summary", { count }));
  }

  function change(next: TemplateDraft) {
    setDraft(next);
  }

  // ---- steps -------------------------------------------------------------------------------------------------------
  function add() {
    const result = addStep(draft);
    if (!result) {
      setLimit("steps");
      return;
    }
    setLimit(null);
    change(result.draft);
    setAnnouncement(t("stepAdded", { position: result.draft.steps.length }));
    focusRequest.current = { kind: "title", key: result.added.key };
  }

  function move(key: string, direction: -1 | 1) {
    const next = moveStep(draft, key, direction);
    change(next);
    focusRequest.current = { kind: "move", key, direction };
    const position = next.steps.findIndex((step) => step.key === key) + 1;
    const moved = next.steps[position - 1];
    setAnnouncement(t("stepMoved", { title: moved?.title.trim() || t("untitled"), position, total: next.steps.length }));
  }

  function remove(key: string) {
    const index = draft.steps.findIndex((step) => step.key === key);
    const result = removeStep(draft, key);
    if (!result) return;
    change(result.draft);
    setRemoved((stack) => [...stack, result.removed]);
    setLimit(null);
    setNote(null);
    setAnnouncement(t("stepRemoved", { title: result.removed.step.title.trim() || t("untitled") }));
    // Focus goes to the step that took its place, else the one before it, else the add button.
    const neighbour = result.draft.steps[index] ?? result.draft.steps[index - 1];
    focusRequest.current = neighbour ? { kind: "title", key: neighbour.key } : { kind: "add" };
  }

  function undo() {
    const last = removed.at(-1);
    if (!last) return;
    setRemoved((stack) => stack.slice(0, -1));
    const result = restoreStep(draft, last);
    const title = last.step.title.trim() || t("untitled");
    if (!result) {
      setNote(t("undoFailed", { title, max: MAX_STEPS }));
      setAnnouncement(t("undoFailed", { title, max: MAX_STEPS }));
      return;
    }
    change(result.draft);
    setNote(result.reanchored ? t("undoReanchored", { title }) : null);
    setAnnouncement(t("stepRestored", { title, position: result.index + 1 }));
    const restored = result.draft.steps[result.index];
    if (restored) focusRequest.current = { kind: "title", key: restored.key };
  }

  // ---- named dates -------------------------------------------------------------------------------------------------
  function addDate() {
    const result = addAnchor(draft);
    if (!result) {
      setLimit("anchors");
      return;
    }
    setLimit(null);
    change(result.draft);
    focusRequest.current = { kind: "anchor", key: result.added.key };
  }

  function removeDate(key: string) {
    const result = removeAnchor(draft, key);
    if ("blockedBy" in result) {
      setBlocked({ key, steps: result.blockedBy });
      return;
    }
    setBlocked(null);
    setLimit(null);
    change(result.draft);
  }

  // ---- saving ------------------------------------------------------------------------------------------------------
  async function lookForExisting(wanted: TemplateDraft) {
    setFailed({ kind: "unknown", check: { phase: "checking" } });
    try {
      const list = await fetchFreshTemplates(queryClient);
      const key = normalizeGreek(wanted.name);
      const found = list.templates.some((entry) => entry.categoryId === wanted.categoryId && normalizeGreek(entry.name) === key);
      setFailed({ kind: "unknown", check: { phase: found ? "found" : "none" } });
    } catch {
      setFailed({ kind: "unknown", check: { phase: "failed" } });
    }
  }

  function send(snapshot: TemplateDraft) {
    const body = requestOf(snapshot);
    const done = () => {
      toast.show(template ? t("saved", { name: body.name }) : t("created", { name: body.name }));
      onClose("saved");
    };
    const failure = (error: unknown) => {
      sending.current = false;
      const outcome = classifyWriteError(error);
      if (outcome.kind === "fields") show(outcome.fields);
      else if (outcome.kind === "unknown" && !template) void lookForExisting(snapshot);
      else setFailed({ kind: "refused", error: outcome.kind === "refused" ? (outcome.error ?? error) : error });
    };
    if (template) replace.mutate(body, { onSuccess: done, onError: failure });
    else create.mutate(body, { onSuccess: done, onError: failure });
  }

  async function submit(confirmed = false) {
    if (sending.current) return;
    setFailed(null);
    const errs = validateRequest(requestOf(draft));
    if (Object.keys(errs).length > 0) {
      show(errs);
      return;
    }
    setErrors({});
    sending.current = true;
    if (template) {
      // The API takes no version of a template, so the check is here: read the list again and compare with what this
      // editor started from (content and review mark). A colleague's change stops the save, takes focus to the panel that
      // shows it and sends nothing; the person decides there.
      try {
        const fresh = await fetchFreshTemplates(queryClient);
        const now = fresh.templates.find((entry) => entry.id === template.id);
        if (!now || (base && changedBehindOurBack(now, base))) {
          sending.current = false;
          focusRequest.current = { kind: "conflict" };
          setConflictShown((count) => count + 1);
          return;
        }
        // What the save does to the review mark is judged on the version just read.
        if (!confirmed && now.reviewedAt !== null && stepsChanged(draft, draftFromTemplate(now))) {
          sending.current = false;
          setConfirmClear(true);
          return;
        }
      } catch (error) {
        sending.current = false;
        setFailed({ kind: "refused", error });
        return;
      }
    }
    send(draft);
  }

  function loadStored() {
    if (!live) return;
    const fresh = draftFromTemplate(live);
    setBase(live);
    setOriginal(fresh);
    setDraft(fresh);
    setRemoved([]);
    setErrors({});
    setFailed(null);
    setNote(null);
    setAnnouncement(t("conflict.stale.loaded"));
  }

  function replaceTheirs() {
    if (!live) return;
    setBase(live);
    setNote(t("conflict.stale.replacing"));
    setAnnouncement(t("conflict.stale.replacing"));
  }

  function requestClose() {
    if (dirty) setConfirmDiscard(true);
    else onClose("closed");
  }

  const lastRemoved = removed.at(-1);
  const unknown = failed?.kind === "unknown" ? failed.check : null;
  const categoryOptions = useMemo(() => {
    const listed = categories.some((category) => category.id === draft.categoryId);
    return { listed };
  }, [categories, draft.categoryId]);

  const nameError = errorOf("name");
  const categoryError = errorOf("categoryId");
  const stepsError = errorOf("steps");
  const anchorsError = errorOf("anchors");

  return (
    <form
      ref={root}
      className="tp-editor"
      noValidate
      aria-labelledby="tp-editor-title"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h2 id="tp-editor-title" className="tp-editor-title">
        {template ? t("titleEdit", { name: template.name }) : t("titleNew")}
      </h2>
      {template ? <p className="small muted tp-note">{t("existingMatters")}</p> : null}

      {gone ? (
        <ConflictPanel title={t("conflict.gone.title")} body={t("conflict.gone.body")}>
          <Button size="sm" onClick={() => onClose("closed")}>
            {t("conflict.gone.close")}
          </Button>
        </ConflictPanel>
      ) : null}
      {stale && live ? (
        <ConflictPanel title={t("conflict.stale.title")} body={t("conflict.stale.body")}>
          <Button size="sm" onClick={() => (dirty ? setConfirmLoad(true) : loadStored())}>
            {t("conflict.stale.load")}
          </Button>
          <Button size="sm" onClick={replaceTheirs}>
            {t("conflict.stale.replace")}
          </Button>
        </ConflictPanel>
      ) : null}
      {clearsMark ? (
        <Notice small role="status">
          {t("clearsMark")}
        </Notice>
      ) : null}
      {note ? (
        <Notice small role="status">
          {note}
        </Notice>
      ) : null}
      {peopleFailed ? (
        <div className="tp-fail" role="alert">
          <p>{t("peopleFailed")}</p>
          <div className="tp-fail-actions">
            <Button size="sm" onClick={onRetryPeople}>
              {t("peopleRetry")}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="tp-head-fields">
        <Field label={t("name")} {...(nameError ? { error: nameError } : {})}>
          <TextInput
            value={draft.name}
            maxLength={NAME_MAX}
            autoComplete="off"
            data-ctl="name"
            onChange={(event) => {
              change({ ...draft, name: event.target.value });
              clearError("name");
            }}
          />
        </Field>
        <Field label={t("category")} {...(categoryError ? { error: categoryError } : {})}>
          <Select
            value={draft.categoryId}
            data-ctl="category"
            onChange={(event) => {
              change({ ...draft, categoryId: event.target.value });
              clearError("categoryId");
            }}
          >
            <option value="">{t("categoryChoose")}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
            {categoryOptions.listed || draft.categoryId === "" ? null : <option value={draft.categoryId}>{t("categoryArchived")}</option>}
          </Select>
        </Field>
      </div>

      <section className="tp-dates" aria-labelledby="tp-dates-title">
        <h3 id="tp-dates-title">{t("dates.title")}</h3>
        <p className="small muted">{t("dates.hint", { max: MAX_ANCHORS })}</p>
        {anchorsError ? (
          <div className="field-error" role="alert">
            {anchorsError}
          </div>
        ) : null}
        {draft.anchors.map((anchor, index) => {
          const labelError = errorOf(`anchors.${index}.label`);
          return (
            <div key={anchor.key} className="tp-date" data-anchor-key={anchor.key}>
              <Field label={t("dates.label", { position: index + 1 })} {...(labelError ? { error: labelError } : {})}>
                <TextInput
                  value={anchor.label}
                  maxLength={LABEL_MAX}
                  autoComplete="off"
                  onChange={(event) => {
                    change(updateAnchor(draft, anchor.key, event.target.value));
                    clearError(`anchors.${index}.label`);
                  }}
                />
              </Field>
              <Button size="sm" aria-label={t("dates.removeOf", { position: index + 1 })} onClick={() => removeDate(anchor.key)}>
                {t("dates.remove")}
              </Button>
              {blocked?.key === anchor.key ? (
                <div className="field-error tp-date-blocked" role="alert">
                  {t("dateInUse", { steps: blocked.steps.join(", ") })}
                </div>
              ) : null}
            </div>
          );
        })}
        <Button size="sm" data-ctl="add-date" onClick={addDate}>
          {t("dates.add")}
        </Button>
        {limit === "anchors" ? (
          <div className="field-error" role="alert">
            {te("tooManyAnchors", { max: MAX_ANCHORS })}
          </div>
        ) : null}
      </section>

      <section className="tp-steps" aria-labelledby="tp-steps-title">
        <h3 id="tp-steps-title">{t("steps.title", { count: draft.steps.length, max: MAX_STEPS })}</h3>
        {stepsError ? (
          <div className="field-error" role="alert">
            {stepsError}
          </div>
        ) : null}
        {draft.steps.length === 0 ? <p className="small muted">{t("steps.empty")}</p> : null}
        {lastRemoved ? (
          <Notice small role="status">
            <span>{t("steps.removed", { title: lastRemoved.step.title.trim() || t("untitled") })}</span>{" "}
            <Button variant="link" size="sm" data-ctl="undo" onClick={undo}>
              {t("steps.undo")}
            </Button>
          </Notice>
        ) : null}
        <ol className="tp-steplist">
          {draft.steps.map((step, index) => (
            <StepFields
              key={step.key}
              step={step}
              position={index + 1}
              total={draft.steps.length}
              anchors={draft.anchors}
              owners={owners}
              errorOf={(field) => errorOf(`steps.${index}.${field}`)}
              onChange={(patch) => {
                change(updateStep(draft, step.key, patch));
                for (const field of Object.keys(patch)) {
                  clearError(`steps.${index}.${field === "offset" ? "offsetValue" : field === "owner" ? "ownerPersonId" : field === "anchorKey" ? "anchorLabel" : field === "unit" ? "offsetUnit" : field}`);
                }
              }}
              onMove={(direction) => move(step.key, direction)}
              onRemove={() => remove(step.key)}
            />
          ))}
        </ol>
        <Button size="sm" data-ctl="add-step" onClick={add}>
          {t("steps.add")}
        </Button>
        {limit === "steps" ? (
          <div className="field-error" role="alert">
            {te("tooManySteps", { max: MAX_STEPS })}
          </div>
        ) : null}
      </section>

      {failed?.kind === "refused" ? (
        <Failure what="save" error={failed.error} retrying={pending} onRetry={() => void submit(true)} onDismiss={() => setFailed(null)} />
      ) : null}
      {unknown ? (
        <UnknownOutcome
          check={unknown}
          onCheckAgain={() => void lookForExisting(draft)}
          onSaveAgain={() => void submit(true)}
          onDone={() => onClose("saved")}
          onDismiss={() => setFailed(null)}
        />
      ) : null}

      <div className="tp-actions">
        {unknown || gone ? null : (
          <Button type="submit" variant="primary" aria-busy={pending || undefined}>
            {template ? t("submitSave") : t("submitCreate")}
          </Button>
        )}
        <Button onClick={requestClose}>{t("cancel")}</Button>
      </div>

      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>
      {guard}

      <Dialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title={t("confirmClear.title")}
        footer={
          <>
            <Button onClick={() => setConfirmClear(false)}>{t("confirmClear.cancel")}</Button>
            <Button
              variant="primary"
              onClick={() => {
                setConfirmClear(false);
                void submit(true);
              }}
            >
              {t("confirmClear.confirm")}
            </Button>
          </>
        }
      >
        <p>{t("confirmClear.body")}</p>
      </Dialog>
      <Dialog
        open={confirmLoad}
        onClose={() => setConfirmLoad(false)}
        title={t("conflict.stale.confirm.title")}
        footer={
          <>
            <Button onClick={() => setConfirmLoad(false)}>{t("conflict.stale.confirm.cancel")}</Button>
            <Button
              variant="primary"
              onClick={() => {
                setConfirmLoad(false);
                loadStored();
              }}
            >
              {t("conflict.stale.confirm.confirm")}
            </Button>
          </>
        }
      >
        <p>{t("conflict.stale.confirm.body")}</p>
      </Dialog>
      <Dialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        title={t("confirmDiscard.title")}
        footer={
          <>
            <Button onClick={() => setConfirmDiscard(false)}>{t("confirmDiscard.stay")}</Button>
            <Button
              variant="primary"
              onClick={() => {
                setConfirmDiscard(false);
                onClose("closed");
              }}
            >
              {t("confirmDiscard.discard")}
            </Button>
          </>
        }
      >
        <p>{t("confirmDiscard.body")}</p>
      </Dialog>
    </form>
  );
}
