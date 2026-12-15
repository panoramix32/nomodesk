import { describe, expect, it } from "vitest";
import { ownerChanged } from "./owner";
import { ApiError } from "@nomodesk/api-client";
import {
  INITIAL_PANEL_STATE,
  MalformedFeedAnswer,
  failureFor,
  needsNewLink,
  outcomeOf,
  panelReducer,
  readCreated,
  revealedFor,
  toWebcal,
  type FeedFailure,
  type PanelState,
  type RevealedFeed,
} from "./state";

const feed: RevealedFeed = {
  owner: "person-1",
  url: "https://api.example/ical/tok-test-not-a-secret/nomodesk.ics",
  createdAt: "2026-12-14T07:00:00.000Z",
  replaced: false,
};
const showing: PanelState = { revealed: feed, busy: null, failure: null };

describe("panelReducer", () => {
  it("clears the URL on screen when any write starts", () => {
    for (const action of ["create", "regenerate", "revoke"] as const) {
      expect(panelReducer(showing, { type: "start", action })).toEqual({ revealed: null, busy: action, failure: null });
    }
  });

  it("keeps the created URL and ends the busy state", () => {
    const busy = panelReducer(INITIAL_PANEL_STATE, { type: "start", action: "create" });
    expect(panelReducer(busy, { type: "created", feed })).toEqual(showing);
  });

  it("records a failure with no URL, and dismissing it keeps the rest", () => {
    const failure: FeedFailure = {
      owner: "person-1",
      action: "regenerate",
      outcome: "unknown",
      error: new Error("boom"),
      before: null,
    };
    const failed = panelReducer(showing, { type: "failed", failure });
    expect(failed).toEqual({ revealed: null, busy: null, failure });
    expect(panelReducer(failed, { type: "dismiss" })).toEqual(INITIAL_PANEL_STATE);
  });

  it("keeps a write in flight busy across a reset, until it settles", () => {
    const busy = panelReducer(showing, { type: "start", action: "create" });
    const reset = panelReducer(busy, { type: "reset" });
    expect(reset).toEqual({ revealed: null, busy: "create", failure: null });
    expect(panelReducer(reset, { type: "settled" })).toEqual(INITIAL_PANEL_STATE);
  });

  it("forgets the URL on hide, revoke and reset", () => {
    expect(panelReducer(showing, { type: "hide" }).revealed).toBeNull();
    expect(panelReducer(showing, { type: "revoked" })).toEqual(INITIAL_PANEL_STATE);
    expect(panelReducer(showing, { type: "reset" })).toEqual(INITIAL_PANEL_STATE);
  });
});

describe("revealedFor", () => {
  it("shows the URL only to the person it was created for", () => {
    expect(revealedFor(showing, "person-1")).toBe(feed);
    expect(revealedFor(showing, "person-2")).toBeNull();
    expect(revealedFor(showing, undefined)).toBeNull();
    expect(revealedFor(INITIAL_PANEL_STATE, "person-1")).toBeNull();
  });
});

describe("toWebcal", () => {
  it("replaces the scheme and nothing else", () => {
    expect(toWebcal("https://api.example/ical/a-b_c/nomodesk.ics")).toBe(
      "webcal://api.example/ical/a-b_c/nomodesk.ics",
    );
    expect(toWebcal("http://localhost:8080/ical/x/nomodesk.ics?y=https:")).toBe(
      "webcal://localhost:8080/ical/x/nomodesk.ics?y=https:",
    );
    expect(toWebcal("HTTPS://API.EXAMPLE/ical/T/nomodesk.ics")).toBe("webcal://API.EXAMPLE/ical/T/nomodesk.ics");
  });

  it("offers no webcal form for a URL that is not http(s)", () => {
    expect(toWebcal("ftp://api.example/x.ics")).toBeNull();
    expect(toWebcal("/ical/x/nomodesk.ics")).toBeNull();
  });
});

describe("ownerChanged", () => {
  it("remembers a first person and drops the state on another person or on none", () => {
    expect(ownerChanged(undefined, "person-1")).toBe(false);
    expect(ownerChanged(undefined, undefined)).toBe(false);
    expect(ownerChanged("person-1", "person-1")).toBe(false);
    expect(ownerChanged("person-1", "person-2")).toBe(true);
    expect(ownerChanged("person-1", undefined)).toBe(true);
  });
});

const failureOf = (overrides: Partial<FeedFailure>): FeedFailure => ({
  owner: "person-1",
  action: "create",
  outcome: "unknown",
  error: null,
  before: null,
  ...overrides,
});
const active = (createdAt: string | null) => ({ active: true, createdAt, lastUsedAt: null });
const none = { active: false, createdAt: null, lastUsedAt: null };

describe("outcomeOf", () => {
  it("calls a 4xx a refusal and everything else unknown", () => {
    expect(outcomeOf(new ApiError({ status: 429, code: "rate-limited", requestId: "" }))).toBe("refused");
    expect(outcomeOf(new ApiError({ status: 400, code: "validation", requestId: "" }))).toBe("refused");
    expect(outcomeOf(new ApiError({ status: 500, code: "server", requestId: "" }))).toBe("unknown");
    expect(outcomeOf(ApiError.network(new Error("offline")))).toBe("unknown");
    expect(outcomeOf(new MalformedFeedAnswer())).toBe("unknown");
  });
});

describe("needsNewLink", () => {
  it("asks for a new link when an unseen link exists", () => {
    expect(needsNewLink(failureOf({ outcome: "dropped" }), undefined)).toBe(true);
    expect(needsNewLink(failureOf({ before: null }), active("2026-12-14T07:00:00.000Z"))).toBe(true);
    expect(needsNewLink(failureOf({ action: "regenerate", before: "a" }), active("b"))).toBe(true);
  });

  it("offers a retry when nothing unseen exists", () => {
    expect(needsNewLink(failureOf({}), none)).toBe(false);
    expect(needsNewLink(failureOf({}), undefined)).toBe(false);
    expect(needsNewLink(failureOf({ action: "regenerate", before: "a" }), active("a"))).toBe(false);
    expect(needsNewLink(failureOf({ outcome: "refused" }), active("b"))).toBe(false);
    expect(needsNewLink(failureOf({ action: "revoke", before: "a" }), active("b"))).toBe(false);
  });
});

describe("failureFor", () => {
  it("shows a failure only to the person it happened to", () => {
    const state: PanelState = { revealed: null, busy: null, failure: failureOf({ owner: "person-1" }) };
    expect(failureFor(state, "person-1")).toBe(state.failure);
    expect(failureFor(state, "person-2")).toBeNull();
  });
});

describe("readCreated", () => {
  it("passes a well-formed answer and refuses one without a string URL, without copying it into the error", () => {
    const answer = {
      url: "https://api.example/ical/tok-test-not-a-secret/nomodesk.ics",
      createdAt: "2026-12-14T07:00:00.000Z",
    };
    expect(readCreated(answer)).toEqual(answer);
    for (const bad of [
      { url: 42, createdAt: answer.createdAt },
      { url: "", createdAt: answer.createdAt },
      { createdAt: answer.createdAt },
      null,
    ]) {
      expect(() => readCreated(bad)).toThrow(MalformedFeedAnswer);
    }
    try {
      readCreated({ url: ["tok-test-not-a-secret"], createdAt: answer.createdAt });
    } catch (error) {
      expect(String(error)).not.toContain("tok-test-not-a-secret");
    }
  });
});
