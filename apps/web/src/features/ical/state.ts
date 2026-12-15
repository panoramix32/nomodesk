// The state of the iCal panel. The feed URL is a credential (SPEC 4.10): it lives here, in the state of the one panel
// that asked for it, and nowhere else (not in the query cache, not in storage, not in the address bar, not in a log).
// Every action clears it first, so a URL that may have stopped working is never on screen; a failure leaves it cleared.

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

export interface FeedFailure {
  action: FeedAction;
  /** The failure as thrown; only its problem code and request id are ever shown. */
  error: unknown;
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
  | { type: "failed"; action: FeedAction; error: unknown }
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
      return { revealed: null, busy: null, failure: { action: event.action, error: event.error } };
    case "dismiss":
      return { ...state, failure: null };
    case "hide":
      return { ...state, revealed: null };
    case "reset":
      return INITIAL_PANEL_STATE;
  }
}

/** The revealed URL if it belongs to the person signed in now, else null (another person never sees it). */
export function revealedFor(state: PanelState, personId: string | undefined): RevealedFeed | null {
  return state.revealed && state.revealed.owner === personId ? state.revealed : null;
}

/**
 * The `webcal://` form of the feed URL: the scheme is replaced and nothing else of the URL is read or changed. A URL that
 * is not http(s) has no webcal form (null), so no link is offered.
 */
export function toWebcal(url: string): string | null {
  const scheme = /^https?:/i;
  return scheme.test(url) ? url.replace(scheme, "webcal:") : null;
}
