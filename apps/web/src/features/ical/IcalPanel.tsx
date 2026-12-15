"use client";
// S-WEB-23: the "iCal subscription" panel of the calendar page (SPEC 4.10). A disclosure: closed, it reads nothing. Open,
// it shows the feed status; "create" (or "new link", after a confirmation) answers the feed URL once, and the panel shows
// it with a copy button and a webcal:// link until the user hides it, closes the panel, leaves or reloads the page, or
// another person signs in. The URL is a credential: it lives only in this component's state (see state.ts).
import { formatDate, type CalendarFeedStatus } from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useReducer, useRef, useState, type RefObject } from "react";
import { AnchorButton, Button, Dialog, Notice, QueryBoundary } from "@/components/ui";
import { describeProblem } from "@/lib/problems";
import { personIdOf, usePersonBinding } from "./owner";
import {
  createFeed,
  forgetFeedStatus,
  forgetOtherStatuses,
  refreshFeedStatus,
  revokeFeed,
  storeFeedStatus,
  useFeedStatus,
} from "./queries";
import {
  INITIAL_PANEL_STATE,
  failureFor,
  needsNewLink,
  outcomeOf,
  panelReducer,
  readCreated,
  revealedFor,
  toWebcal,
  type FeedAction,
  type FeedFailure,
  type RevealedFeed,
} from "./state";
import "./ical.css";

type Confirmation = "regenerate" | "revoke";
type FocusTarget = "revealed" | "create" | "status";

const ANNOUNCE_DELAY_MS = 60;

export function IcalPanel() {
  const t = useTranslations("ical");
  const queryClient = useQueryClient();
  const headingId = useId();
  const regionId = useId();

  const [open, setOpen] = useState(false);
  const [state, dispatch] = useReducer(panelReducer, INITIAL_PANEL_STATE);
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const [announcement, setAnnouncement] = useState("");

  // One write at a time, whatever the clicks (a ref, because state updates arrive after a second click).
  const inFlight = useRef(false);
  // Bumped whenever what the panel holds is dropped: an answer that arrives after that is not shown.
  const generation = useRef(0);
  const pendingFocus = useRef<FocusTarget | null>(null);
  const announceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const revealedRef = useRef<HTMLHeadingElement>(null);
  const statusBoxRef = useRef<HTMLDivElement>(null);
  const urlRef = useRef<HTMLTextAreaElement>(null);

  const forget = useCallback(() => {
    generation.current += 1;
    clearTimeout(announceTimer.current);
    dispatch({ type: "reset" });
    setConfirming(null);
    setAnnouncement("");
  }, []);

  const personId = usePersonBinding(() => {
    forget();
    // The status of the person before goes as well (the query itself is keyed by person, so it never renders for another).
    forgetOtherStatuses(queryClient, personIdOf(queryClient));
  });

  const status = useFeedStatus(personId, open);
  const shown = revealedFor(state, personId);
  const failure = failureFor(state, personId);

  useEffect(
    () => () => {
      generation.current += 1;
      clearTimeout(announceTimer.current);
      // Nothing read while the panel was on screen is kept for a later one (the next person may be someone else).
      forgetFeedStatus(queryClient);
    },
    [queryClient],
  );

  // Focus follows the work: to the URL after a create, to "create" after a revoke, to the status after hiding.
  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    const element =
      target === "revealed"
        ? revealedRef.current
        : statusBoxRef.current?.querySelector<HTMLElement>(`[data-focus="${target}"]`);
    if (!element) return;
    pendingFocus.current = null;
    element.focus();
  });

  /** Speaks `message` in the panel's live region (cleared first, so the same message is spoken again). */
  function announce(message: string) {
    clearTimeout(announceTimer.current);
    setAnnouncement("");
    announceTimer.current = setTimeout(() => setAnnouncement(message), ANNOUNCE_DELAY_MS);
  }

  async function run(action: FeedAction) {
    if (inFlight.current) return;
    inFlight.current = true;
    const ticket = generation.current;
    const owner = personIdOf(queryClient);
    const known = status.data;
    const before = known?.active ? (known.createdAt ?? null) : null;
    const replacing = action === "regenerate" || known?.active === true;
    const sameOwner = () => personIdOf(queryClient) === owner;
    // Still the same view: not closed, not left, no other person since the write started.
    const current = () => generation.current === ticket && sameOwner();
    dispatch({ type: "start", action });
    clearTimeout(announceTimer.current);
    setAnnouncement("");
    try {
      if (action === "revoke") {
        await revokeFeed();
        if (!sameOwner()) {
          dispatch({ type: "settled" });
          return;
        }
        storeFeedStatus(queryClient, owner, { active: false, createdAt: null, lastUsedAt: null });
        dispatch({ type: "revoked" });
        if (current()) {
          pendingFocus.current = "create";
          announce(t("announce.revoked"));
        }
      } else {
        const created = readCreated(await createFeed());
        if (!sameOwner()) {
          dispatch({ type: "settled" });
          return;
        }
        storeFeedStatus(queryClient, owner, { active: true, createdAt: created.createdAt, lastUsedAt: null });
        if (current()) {
          const feed: RevealedFeed = { owner, url: created.url, createdAt: created.createdAt, replaced: replacing };
          dispatch({ type: "created", feed });
          pendingFocus.current = "revealed";
          announce(t("announce.created"));
        } else {
          // The panel let go of this answer (closed meanwhile): the link exists, its URL is never shown.
          dispatch({ type: "failed", failure: { owner, action, outcome: "dropped", error: null, before } });
        }
      }
    } catch (error) {
      if (!sameOwner()) {
        dispatch({ type: "settled" });
        return;
      }
      refreshFeedStatus(queryClient, owner);
      dispatch({ type: "failed", failure: { owner, action, outcome: outcomeOf(error), error, before } });
    } finally {
      inFlight.current = false;
    }
  }

  function toggle() {
    if (open) {
      forget();
      forgetFeedStatus(queryClient);
    }
    setOpen(!open);
  }

  function ask(confirmation: Confirmation) {
    if (inFlight.current) return;
    setConfirming(confirmation);
  }

  function confirm() {
    const action = confirming;
    setConfirming(null);
    if (action) void run(action);
  }

  function hide() {
    dispatch({ type: "hide" });
    pendingFocus.current = "status";
  }

  /** Copies inside the click handler; without the Clipboard API (or when it refuses) the URL is selected instead. */
  function copy(url: string) {
    const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
    const selectInstead = () => {
      urlRef.current?.focus();
      urlRef.current?.select();
      announce(t("announce.copyFailed"));
    };
    if (typeof clipboard?.writeText !== "function") {
      selectInstead();
      return;
    }
    clipboard.writeText(url).then(() => announce(t("announce.copied")), selectInstead);
  }

  const busy = state.busy !== null;

  return (
    <section className="ical" aria-labelledby={headingId}>
      <h2 className="ical-head" id={headingId}>
        <button type="button" className="ical-toggle" aria-expanded={open} aria-controls={regionId} onClick={toggle}>
          {t("toggle")}
        </button>
      </h2>
      <div id={regionId} className="ical-body" hidden={!open}>
        {open ? (
          <>
            <p className="ical-intro">{t("intro")}</p>
            <Notice small className="ical-warning">
              <p>{t("warning")}</p>
              <p>{t("icloud")}</p>
            </Notice>
            {failure ? (
              <FailureAlert
                failure={failure}
                newLink={needsNewLink(failure, status.data)}
                busy={busy}
                onRetry={(action) => void run(action)}
                onNewLink={() => ask("regenerate")}
                onDismiss={() => dispatch({ type: "dismiss" })}
              />
            ) : null}
            {shown ? (
              <RevealedBox
                feed={shown}
                headingRef={revealedRef}
                urlRef={urlRef}
                onCopy={() => copy(shown.url)}
                onHide={hide}
              />
            ) : null}
            <div ref={statusBoxRef}>
              <QueryBoundary query={status}>
                {(data) => (
                  <StatusRow
                    status={data}
                    busy={state.busy}
                    onCreate={() => void run("create")}
                    onRegenerate={() => ask("regenerate")}
                    onRevoke={() => ask("revoke")}
                  />
                )}
              </QueryBoundary>
            </div>
            <p role="status" className="ical-live">
              {state.busy ? t(`busy.${state.busy}`) : announcement}
            </p>
          </>
        ) : null}
      </div>
      <Dialog
        open={confirming !== null}
        onClose={() => setConfirming(null)}
        title={confirming === "revoke" ? t("revokeDialog.title") : t("regenerateDialog.title")}
        footer={
          <>
            <Button onClick={() => setConfirming(null)}>
              {confirming === "revoke" ? t("revokeDialog.cancel") : t("regenerateDialog.cancel")}
            </Button>
            <Button variant="primary" onClick={confirm}>
              {confirming === "revoke" ? t("revokeDialog.confirm") : t("regenerateDialog.confirm")}
            </Button>
          </>
        }
      >
        <p>{confirming === "revoke" ? t("revokeDialog.body") : t("regenerateDialog.body")}</p>
      </Dialog>
    </section>
  );
}

interface StatusRowProps {
  status: CalendarFeedStatus;
  busy: FeedAction | null;
  onCreate: () => void;
  onRegenerate: () => void;
  onRevoke: () => void;
}

function StatusRow({ status, busy, onCreate, onRegenerate, onRevoke }: StatusRowProps) {
  const t = useTranslations("ical");
  const blocked = busy !== null || undefined;
  if (!status.active) {
    return (
      <div className="ical-status">
        <p className="ical-state">{t("status.none")}</p>
        <div className="ical-actions">
          <Button
            data-focus="create"
            variant="primary"
            aria-busy={busy === "create" || undefined}
            aria-disabled={blocked}
            onClick={onCreate}
          >
            {t("actions.create")}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="ical-status">
      <p data-focus="status" tabIndex={-1} className="ical-state">
        {status.createdAt ? t("status.active", { date: formatDate(status.createdAt) }) : t("status.activeUndated")}
      </p>
      <p className="small muted">
        {status.lastUsedAt ? t("status.lastUsed", { date: formatDate(status.lastUsedAt) }) : t("status.neverUsed")}
      </p>
      <div className="ical-actions">
        <Button aria-busy={busy === "regenerate" || undefined} aria-disabled={blocked} onClick={onRegenerate}>
          {t("actions.regenerate")}
        </Button>
        <Button aria-busy={busy === "revoke" || undefined} aria-disabled={blocked} onClick={onRevoke}>
          {t("actions.revoke")}
        </Button>
      </div>
    </div>
  );
}

interface RevealedBoxProps {
  feed: RevealedFeed;
  headingRef: RefObject<HTMLHeadingElement | null>;
  urlRef: RefObject<HTMLTextAreaElement | null>;
  onCopy: () => void;
  onHide: () => void;
}

function RevealedBox({ feed, headingRef, urlRef, onCopy, onHide }: RevealedBoxProps) {
  const t = useTranslations("ical");
  const urlId = useId();
  const onceId = useId();
  const webcal = toWebcal(feed.url);
  return (
    <div className="ical-reveal">
      <h3 ref={headingRef} tabIndex={-1} className="ical-reveal-title">
        {t("revealed.title")}
      </h3>
      {feed.replaced ? <p className="ical-replaced">{t("revealed.replaced")}</p> : null}
      <p id={onceId} className="small">
        {t("revealed.once")}
      </p>
      <label htmlFor={urlId} className="field-label">
        {t("revealed.label")}
      </label>
      <textarea
        ref={urlRef}
        id={urlId}
        className="input ical-url"
        readOnly
        rows={3}
        value={feed.url}
        spellCheck={false}
        autoComplete="off"
        aria-describedby={onceId}
        onFocus={(event) => event.currentTarget.select()}
      />
      <div className="ical-actions">
        <Button variant="primary" onClick={onCopy}>
          {t("revealed.copy")}
        </Button>
        {webcal ? (
          <AnchorButton href={webcal} rel="noreferrer">
            {t("revealed.open")}
          </AnchorButton>
        ) : null}
        <Button variant="link" onClick={onHide}>
          {t("revealed.hide")}
        </Button>
      </div>
    </div>
  );
}

interface FailureAlertProps {
  failure: FeedFailure;
  /** An active link exists that the person never saw: offer a new link instead of a retry. */
  newLink: boolean;
  busy: boolean;
  onRetry: (action: FeedAction) => void;
  onNewLink: () => void;
  onDismiss: () => void;
}

/** What went wrong, said by outcome: a refusal changed nothing, an unknown outcome may have changed the feed. */
function FailureAlert({ failure, newLink, busy, onRetry, onNewLink, onDismiss }: FailureAlertProps) {
  const t = useTranslations("ical");
  const errors = useTranslations("errors");
  // Problem codes are data, not literals, so this translator is looked up by a runtime key.
  const codes = useTranslations("errors.codes") as unknown as ((key: string) => string) & { has(key: string): boolean };
  const view = describeProblem(failure.error);
  const reason = view.codeKey && codes.has(view.codeKey) ? codes(view.codeKey) : errors("generic");
  const message =
    failure.outcome === "dropped"
      ? t("failed.dropped")
      : failure.outcome === "refused"
        ? `${t(`failed.refused.${failure.action}`)} ${reason}`
        : `${t(`failed.unknown.${failure.action}`)} ${reason}`;
  return (
    <div role="alert" className="ical-fail">
      <p>{message}</p>
      {newLink && failure.outcome !== "dropped" ? <p>{t("failed.unseen")}</p> : null}
      {view.requestId ? <p className="small">{errors("requestId", { id: view.requestId })}</p> : null}
      <div className="ical-actions">
        {newLink ? (
          <Button size="sm" variant="primary" aria-disabled={busy || undefined} onClick={onNewLink}>
            {t("failed.newLink")}
          </Button>
        ) : (
          <Button size="sm" variant="primary" aria-disabled={busy || undefined} onClick={() => onRetry(failure.action)}>
            {t("failed.retry")}
          </Button>
        )}
        <Button size="sm" variant="link" onClick={onDismiss}>
          {t("failed.dismiss")}
        </Button>
      </div>
    </div>
  );
}
