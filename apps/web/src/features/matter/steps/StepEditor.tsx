"use client";
// The editor of one chain (S-WEB-12): the open steps become a draft in the browser (text, owner, date, deadline flag, move,
// remove with undo, add) and finishing the edit sends the whole list in one PUT with the version the draft came from.
// Done steps are shown as text and are never sent, moved or removed.
//   - A failed save stays on screen with a retry and a dismiss; the draft is kept.
//   - A stale version (409) writes nothing: the draft stays visible next to the steps as the other user saved them. The default
//     keeps the live steps and applies only the user's own edits on them; saving the list as it is asks first and names every
//     step it would delete or overwrite.
import type { Chain, MatterPageResponse } from "@nomodesk/shared";
import { useIsFetching } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, Checkbox, Notice } from "@/components/ui";
import { AutoTextarea } from "./AutoTextarea";
import { usePeopleList } from "@/lib/people";
import { matterQueryKey } from "../queries";
import {
  addToDraft,
  draftChainLength,
  draftFromChain,
  isDraftDirty,
  moveInDraft,
  removeFromDraft,
  requestOf,
  restoreToDraft,
  updateInDraft,
  type ChainDraft,
  type DraftStep,
  type RemovedStep,
} from "./draft";
import { useReplaceChain } from "./mutations";
import { fieldErrorsOf, useProblemText } from "./problemText";
import { StaleConfirm, MergedReport, StalePanel } from "./StalePanel";
import { diffStale, rebaseOnLive, withoutVanishedSteps, type Merged } from "./stale";
import { StepDateField } from "./StepDateField";
import { StepMarker } from "./StepItem";
import { useUnsavedGuard } from "./useUnsavedGuard";
import "./steps.css";

export interface StepEditorProps {
  page: MatterPageResponse;
  chain: Chain;
  /** The name of a person for the owner list when the people directory does not hold them. */
  ownerName: (personId: string) => string | undefined;
  /** The business date from the API; undefined while unknown. */
  today: string | undefined;
  /** The editor is closed: `saved` after a PUT, `unchanged` when nothing was changed and nothing was sent. */
  onFinished: (outcome: "saved" | "unchanged") => void;
}

type FocusRequest = { kind: "move"; key: string; direction: -1 | 1 } | { kind: "undo" } | { kind: "text"; key: string };

const STALE_CODE = "chain.stale";

export function StepEditor({ page, chain, ownerName, today, onFinished }: StepEditorProps) {
  const t = useTranslations("steps.editor");
  const problems = useProblemText();
  const toast = useToast();
  const matterId = page.matter.id;
  const replace = useReplaceChain(matterId);
  const people = usePeopleList();
  const refreshing = useIsFetching({ queryKey: matterQueryKey(matterId) }) > 0;

  // The chain as it was when editing began: the done steps shown, the chain length, and the baseline for "changed".
  const [baseChain, setBaseChain] = useState(chain);
  const [original, setOriginal] = useState<ChainDraft>(() => draftFromChain(chain));
  const [draft, setDraft] = useState<ChainDraft>(original);
  const [removed, setRemoved] = useState<RemovedStep[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [report, setReport] = useState<Pick<
    Merged,
    "conflicts" | "retained" | "nowDone" | "gone" | "orderNotApplied"
  > | null>(null);
  const [undoFailed, setUndoFailed] = useState<string | null>(null);
  const [newText, setNewText] = useState("");
  const [newError, setNewError] = useState(false);
  const [blank, setBlank] = useState<ReadonlySet<string>>(new Set());
  const saving = useRef(false);
  const focusRequest = useRef<FocusRequest | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const dirty = isDraftDirty(draft, original);
  const guard = useUnsavedGuard(dirty);
  const stale = replace.isError && replace.error.code === STALE_CODE;
  const diff = useMemo(() => (stale ? diffStale(original, draft, chain) : null), [stale, original, draft, chain]);
  const serverFieldErrors = useMemo(() => fieldErrorsOf(replace.error), [replace.error]);

  const owners = useMemo(() => {
    const users = (people.data ?? []).filter((person) => person.kind === "user");
    return users.map((person) => ({ id: person.id, name: person.fullName }));
  }, [people.data]);

  // Moves focus where the last action wanted it, after the commit that made the target exist.
  useEffect(() => {
    const request = focusRequest.current;
    if (!request || !root.current) return;
    focusRequest.current = null;
    const find = (selector: string) => root.current?.querySelector<HTMLElement>(selector) ?? null;
    if (request.kind === "undo") {
      find("[data-ctl='undo']")?.focus();
    } else if (request.kind === "text") {
      find(`[data-step-key='${request.key}'] [data-ctl='text']`)?.focus();
    } else {
      const wanted = request.direction === -1 ? "up" : "down";
      const other = request.direction === -1 ? "down" : "up";
      const first = find(`[data-step-key='${request.key}'] [data-ctl='${wanted}']`) as HTMLButtonElement | null;
      const target = first && !first.disabled ? first : find(`[data-step-key='${request.key}'] [data-ctl='${other}']`);
      target?.focus();
    }
  });

  function change(next: ChainDraft) {
    setDraft(next);
  }

  function move(key: string, direction: -1 | 1) {
    const index = draft.steps.findIndex((step) => step.key === key);
    const next = moveInDraft(draft, index, direction);
    const moved = next.steps.find((step) => step.key === key);
    change(next);
    focusRequest.current = { kind: "move", key, direction };
    if (moved) {
      setAnnouncement(
        t("moved", { title: moved.title, position: moved.position, total: draftChainLength(baseChain, next) }),
      );
    }
  }

  function remove(key: string) {
    const result = removeFromDraft(draft, key);
    if (!result.removed) return;
    change(result.draft);
    setRemoved((stack) => [...stack, result.removed as RemovedStep]);
    setUndoFailed(null);
    focusRequest.current = { kind: "undo" };
  }

  function undo() {
    const last = removed.at(-1);
    if (!last) return;
    const result = restoreToDraft(draft, last);
    setRemoved((stack) => stack.slice(0, -1));
    if (!result) {
      // The steps around it are gone: say so instead of putting it somewhere arbitrary.
      setUndoFailed(t("undoFailed", { title: last.step.title }));
      setAnnouncement(t("undoFailed", { title: last.step.title }));
      return;
    }
    setUndoFailed(null);
    change(result.draft);
    const restored = result.draft.steps[result.index];
    if (restored) {
      setAnnouncement(t("undone", { title: restored.title, position: restored.position }));
      focusRequest.current = { kind: "text", key: restored.key };
    }
  }

  function add() {
    const text = newText.trim();
    if (!text) {
      setNewError(true);
      root.current?.querySelector<HTMLElement>("[data-ctl='new']")?.focus();
      return;
    }
    const next = addToDraft(draft, { title: text, ownerPersonId: page.matter.leadPersonId, today });
    const added = next.steps.at(-1) as DraftStep;
    change(next);
    setNewText("");
    setNewError(false);
    setAnnouncement(t("added", { position: added.position, title: added.title }));
    focusRequest.current = { kind: "text", key: added.key };
  }

  function submit(body: ChainDraft) {
    if (saving.current) return;
    saving.current = true;
    replace.mutate(
      { chainId: chain.id, body: requestOf(body) },
      {
        onSuccess: () => {
          toast.show(t("saved"));
          onFinished("saved");
        },
        onSettled: () => {
          saving.current = false;
        },
      },
    );
  }

  function finish() {
    const empty = new Set(draft.steps.filter((step) => step.title.trim() === "").map((step) => step.key));
    setBlank(empty);
    if (empty.size > 0) {
      const first = [...empty][0];
      root.current?.querySelector<HTMLElement>(`[data-step-key='${first}'] [data-ctl='text']`)?.focus();
      return;
    }
    if (!dirty && !stale) {
      onFinished("unchanged");
      return;
    }
    submit(draft);
  }

  function keepTheirs() {
    const fresh = draftFromChain(chain);
    setBaseChain(chain);
    setOriginal(fresh);
    setDraft(fresh);
    setRemoved([]);
    setBlank(new Set());
    setReport(null);
    replace.reset();
  }

  // The default: every live step stays, the user's own edits are applied on top; nothing is sent until the user finishes.
  function reapply() {
    const merged = rebaseOnLive(original, draft, chain);
    setBaseChain(chain);
    setOriginal(draftFromChain(chain));
    setDraft(merged.draft);
    setRemoved([]);
    setUndoFailed(null);
    setBlank(new Set());
    setReport({
      conflicts: merged.conflicts,
      retained: merged.retained,
      nowDone: merged.nowDone,
      gone: merged.gone,
      orderNotApplied: merged.orderNotApplied,
    });
    replace.reset();
  }

  function saveAsIs() {
    if (diff?.needsConfirm) {
      setConfirming(true);
      return;
    }
    sendAsIs();
  }

  function sendAsIs() {
    setConfirming(false);
    const sent = withoutVanishedSteps(draft, chain);
    setBaseChain(chain);
    setDraft(sent);
    submit(sent);
  }

  function onNewKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      add();
    }
  }

  // Done rows come from the chain as it was when editing began, open rows from the draft; both in position order.
  const rows = useMemo(() => {
    const done = baseChain.steps
      .filter((step) => step.status === "done")
      .map((step) => ({ position: step.position ?? 0, done: step }));
    const open = draft.steps.map((step) => ({ position: step.position, open: step }));
    return [...done, ...open].sort((a, b) => a.position - b.position);
  }, [baseChain, draft.steps]);

  const length = draftChainLength(baseChain, draft);
  const firstIndex = 0;
  const lastIndex = draft.steps.length - 1;
  const lastRemoved = removed.at(-1);

  const ownerOptions = (row: DraftStep) => {
    const listed = owners.some((owner) => owner.id === row.ownerPersonId);
    return listed
      ? owners
      : [...owners, { id: row.ownerPersonId, name: ownerName(row.ownerPersonId) ?? t("otherOwner") }];
  };

  const rowErrors = (index: number): string[] =>
    serverFieldErrorsAt(serverFieldErrors, index).map((entry) => problems.ofCode(entry.code) ?? t("failed"));

  return (
    <div className="st-editor" ref={root}>
      <p className="small muted st-hint">{t("hint")}</p>

      {stale && diff ? (
        <StalePanel
          chain={chain}
          diff={diff}
          loading={refreshing}
          sending={replace.isPending}
          ownerName={(personId) => ownerName(personId)}
          onReapply={reapply}
          onDiscard={keepTheirs}
          onSaveAsIs={saveAsIs}
        />
      ) : null}
      {confirming && diff ? (
        <StaleConfirm diff={diff} ownerName={ownerName} onConfirm={sendAsIs} onCancel={() => setConfirming(false)} />
      ) : null}
      {report && !stale ? <MergedReport {...report} ownerName={ownerName} onDismiss={() => setReport(null)} /> : null}
      {undoFailed ? (
        <Notice small role="status">
          {undoFailed}
        </Notice>
      ) : null}

      {replace.isError && !stale ? (
        <div className="mt-fail" role="alert">
          <span>
            {t("failed")} {problems.ofError(replace.error, "")}
          </span>
          <Button variant="link" size="sm" disabled={replace.isPending} onClick={finish}>
            {t("failedRetry")}
          </Button>
          <Button variant="link" size="sm" onClick={() => replace.reset()}>
            {t("failedDismiss")}
          </Button>
        </div>
      ) : null}

      {people.isError ? (
        <div className="mt-fail" role="alert">
          <span>{t("peopleFailed")}</span>
          <Button variant="link" size="sm" disabled={people.isFetching} onClick={() => void people.refetch()}>
            {t("peopleRetry")}
          </Button>
        </div>
      ) : null}

      {lastRemoved ? (
        <Notice small role="status">
          <span>{t("removed", { title: lastRemoved.step.title })}</span>{" "}
          <Button variant="link" size="sm" data-ctl="undo" onClick={undo}>
            {t("undo")}
          </Button>
        </Notice>
      ) : null}

      <ol className="mt-steplist st-edit">
        {rows.map((row) => {
          if ("done" in row) {
            return (
              <li key={row.done.id} className="mt-step mt-done">
                <StepMarker done position={row.position} chainLength={length} />
                <div className="mt-stepbody">
                  <div className="mt-t">{row.done.title}</div>
                  <div className="mt-m">{t("doneStep")}</div>
                </div>
              </li>
            );
          }
          const step = row.open;
          const index = draft.steps.findIndex((candidate) => candidate.key === step.key);
          const errors = rowErrors(index);
          return (
            <li key={step.key} className="mt-step st-row" data-step-key={step.key}>
              <StepMarker done={false} position={step.position} chainLength={length} />
              <div className="mt-stepbody">
                <AutoTextarea
                  className="input st-text"
                  rows={2}
                  data-ctl="text"
                  aria-label={t("textLabel", { title: step.label })}
                  aria-invalid={blank.has(step.key) ? true : undefined}
                  value={step.title}
                  onChange={(event) => change(updateInDraft(draft, step.key, { title: event.target.value }))}
                />
                {blank.has(step.key) ? (
                  <div className="field-error" role="alert">
                    {t("titleRequired")}
                  </div>
                ) : null}
                <div className="st-ctl">
                  <div className="st-r1">
                    <select
                      className="input st-owner"
                      aria-label={t("ownerLabel", { title: step.label })}
                      value={step.ownerPersonId}
                      onChange={(event) =>
                        change(updateInDraft(draft, step.key, { ownerPersonId: event.target.value }))
                      }
                    >
                      {ownerOptions(step).map((owner) => (
                        <option key={owner.id} value={owner.id}>
                          {owner.name}
                        </option>
                      ))}
                    </select>
                    <StepDateField
                      value={step.dueOn}
                      label={t("dateLabel", { title: step.label })}
                      invalidMessage={t("dateFormat")}
                      onCommit={(iso) => change(updateInDraft(draft, step.key, { dueOn: iso }))}
                    />
                  </div>
                  <div className="st-r2">
                    <Checkbox
                      label={t("deadline")}
                      aria-label={t("deadlineLabel", { title: step.label })}
                      checked={step.isDeadline}
                      onChange={(event) => change(updateInDraft(draft, step.key, { isDeadline: event.target.checked }))}
                    />
                    <span className="st-buttons">
                      <Button
                        size="sm"
                        data-ctl="up"
                        aria-label={t("moveUp", { title: step.label })}
                        disabled={index === firstIndex}
                        onClick={() => move(step.key, -1)}
                      >
                        <span aria-hidden="true">{t("arrowUp")}</span>
                      </Button>
                      <Button
                        size="sm"
                        data-ctl="down"
                        aria-label={t("moveDown", { title: step.label })}
                        disabled={index === lastIndex}
                        onClick={() => move(step.key, 1)}
                      >
                        <span aria-hidden="true">{t("arrowDown")}</span>
                      </Button>
                      <Button
                        size="sm"
                        data-ctl="remove"
                        aria-label={t("remove", { title: step.label })}
                        onClick={() => remove(step.key)}
                      >
                        {t("removeText")}
                      </Button>
                    </span>
                  </div>
                </div>
                {errors.map((message, at) => (
                  <div key={at} className="field-error" role="alert">
                    {message}
                  </div>
                ))}
                {step.howNote ? <div className="mt-how">{t("howNote", { note: step.howNote })}</div> : null}
              </div>
            </li>
          );
        })}
      </ol>

      <div className="st-add">
        <input
          type="text"
          className="input"
          data-ctl="new"
          aria-label={t("newStep")}
          aria-invalid={newError ? true : undefined}
          placeholder={t("newStepPlaceholder")}
          value={newText}
          onChange={(event) => {
            setNewText(event.target.value);
            setNewError(false);
          }}
          onKeyDown={onNewKeyDown}
        />
        <Button size="sm" onClick={add}>
          {t("add")}
        </Button>
      </div>
      {newError ? (
        <div className="field-error" role="alert">
          {t("newStepEmpty")}
        </div>
      ) : null}

      <Button
        variant="primary"
        size="sm"
        className="st-finish"
        aria-busy={replace.isPending || undefined}
        onClick={finish}
      >
        {t("finish")}
      </Button>

      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>
      {guard}
    </div>
  );
}

function serverFieldErrorsAt(errors: ReturnType<typeof fieldErrorsOf>, index: number) {
  const prefix = `steps.${index}.`;
  return errors.filter((entry) => entry.path.startsWith(prefix) || entry.path === `steps.${index}`);
}
