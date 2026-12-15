// The state of the iCal panel. The feed URL is a credential (SPEC 4.10): it lives here, in the state of the one panel
// that asked for it, and nowhere else (not in the query cache, not in storage, not in the address bar, not in a log).
// Every action clears it first, so a URL that may have stopped working is never on screen; a failure leaves it cleared.
import { isApiError } from "@nomodesk/api-client";
import { CalendarFeedCreated, type CalendarFeedStatus } from "@nomodesk/shared";

/** What the panel can ask the API to do. "regenerate" is a create while a feed exists (the old URL stops working). */
export type FeedAction = "create" | "regenerate" | "revoke";

/** The URL shown once, with the person it was created for. */
export interface RevealedFeed {
  owner: string | undefined;
  url: string;
  createdAt: string;
  /** True when this URL replaced an existing one, so the old link stopped working. */
  replaced: boolean;
}

/**
 * How a write ended badly. `refused`: the API answered 4xx, so nothing changed. `unknown`: no answer, a 5xx or an answer
 * the panel cannot read, so the write may have happened. `dropped`: a link was created, but its answer arrived after the
 * panel had let go of it (closed meanwhile), so its URL can never be shown.
 */
export type FailureOutcome = "refused" | "unknown" | "dropped";

export interface FeedFailure {
  owner: string | undefined;
  action: FeedAction;
  outcome: FailureOutcome;
  /** The failure as thrown (null when dropped); only its problem code and request id are ever shown. */
  error: unknown;
  /** `createdAt` of the feed the panel knew when the write started (null without one): tells a new link from the old. */
  before: string | null;
}

export interface PanelState {
  revealed: RevealedFeed | null;
  busy: FeedAction | null;
  failure: FeedFailure | null;
}

export type PanelEvent =
  | { type: "start"; action: FeedAction }
  | { type: "created"; feed: RevealedFeed }
  | { type: "revoked" }
  | { type: "failed"; failure: FeedFailure }
  | { type: "settled" }
  | { type: "dismiss" }
  | { type: "hide" }
  | { type: "reset" };

export const INITIAL_PANEL_STATE: PanelState = { revealed: null, busy: null, failure: null };

export function panelReducer(state: PanelState, event: PanelEvent): PanelState {
  switch (event.type) {
    case "start":
      // The URL on screen is about to stop working (regenerate, revoke) or is not there yet (create).
      return { revealed: null, busy: event.action, failure: null };
    case "created":
      return { revealed: event.feed, busy: null, failure: null };
    case "revoked":
      return { revealed: null, busy: null, failure: null };
    case "failed":
      // The outcome of a failed write may be unknown (no answer, 5xx): never keep a URL that may be stale.
      return { revealed: null, busy: null, failure: event.failure };
    case "settled":
      // A write whose answer belongs to nobody on screen any more (another person signed in) only ends the busy state.
      return { ...state, busy: null };
    case "dismiss":
      return { ...state, failure: null };
    case "hide":
      return { ...state, revealed: null };
    case "reset":
      // A write still in flight stays busy until it settles, so no second write can race it.
      return { ...INITIAL_PANEL_STATE, busy: state.busy };
  }
}

/** The revealed URL if it belongs to the person signed in now, else null (another person never sees it). */
export function revealedFor(state: PanelState, personId: string | undefined): RevealedFeed | null {
  return state.revealed && state.revealed.owner === personId ? state.revealed : null;
}

/** The failure if it belongs to the person signed in now, else null. */
export function failureFor(state: PanelState, personId: string | undefined): FeedFailure | null {
  return state.failure && state.failure.owner === personId ? state.failure : null;
}

/** A 4xx answer is a refusal (nothing changed); anything else may have changed the feed. */
export function outcomeOf(error: unknown): "refused" | "unknown" {
  return isApiError(error) && error.status >= 400 && error.status < 500 ? "refused" : "unknown";
}

/**
 * True when an active link exists that the person never saw and cannot see again: a create whose answer was dropped, or
 * a create or regenerate with an unknown outcome after which the status shows a link other than the one known before.
 */
export function needsNewLink(failure: FeedFailure, status: CalendarFeedStatus | undefined): boolean {
  if (failure.outcome === "dropped") return true;
  if (failure.outcome !== "unknown" || failure.action === "revoke" || !status?.active) return false;
  return status.createdAt !== failure.before;
}

/** Thrown for a create answer without a readable URL: the feed may exist, so it takes the unknown-outcome path. */
export class MalformedFeedAnswer extends Error {
  constructor() {
    // A fixed message: the answer itself may hold the token and is never copied into the error.
    super("calendar-feed.malformed-answer");
    this.name = "MalformedFeedAnswer";
  }
}

/** Checks the create answer at runtime before anything renders it. */
export function readCreated(answer: unknown): CalendarFeedCreated {
  const parsed = CalendarFeedCreated.safeParse(answer);
  if (!parsed.success || parsed.data.url.length === 0) throw new MalformedFeedAnswer();
  return parsed.data;
}

/**
 * The `webcal://` form of the feed URL: the scheme is replaced and nothing else of the URL is read or changed. A URL that
 * is not http(s) has no webcal form (null), so no link is offered.
 */
export function toWebcal(url: string): string | null {
  const scheme = /^https?:/i;
  return scheme.test(url) ? url.replace(scheme, "webcal:") : null;
}
