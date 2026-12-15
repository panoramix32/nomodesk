import { describe, expect, it } from "vitest";
import { ownerChanged } from "./owner";
import { INITIAL_PANEL_STATE, panelReducer, revealedFor, toWebcal, type PanelState, type RevealedFeed } from "./state";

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
    const error = new Error("boom");
    const failed = panelReducer(showing, { type: "failed", action: "regenerate", error });
    expect(failed).toEqual({ revealed: null, busy: null, failure: { action: "regenerate", error } });
    expect(panelReducer(failed, { type: "dismiss" })).toEqual(INITIAL_PANEL_STATE);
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
    expect(toWebcal("https://api.example/ical/a-b_c/nomodesk.ics")).toBe("webcal://api.example/ical/a-b_c/nomodesk.ics");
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
