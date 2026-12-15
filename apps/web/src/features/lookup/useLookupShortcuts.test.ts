import { describe, expect, it } from "vitest";
import { lookupShortcutOpens } from "./useLookupShortcuts";

function key(init: KeyboardEventInit, target?: HTMLElement): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  if (target) Object.defineProperty(event, "target", { value: target });
  return event;
}

describe("which key presses open the lookup", () => {
  it("opens on a slash when the focus is on the page, not in a text field", () => {
    expect(lookupShortcutOpens(key({ key: "/" }, document.body), false)).toBe(true);
    expect(lookupShortcutOpens(key({ key: "/" }, document.createElement("textarea")), false)).toBe(false);
    expect(lookupShortcutOpens(key({ key: "/" }, document.createElement("input")), false)).toBe(false);
  });

  it("does not open on a slash while another modal dialog is open", () => {
    expect(lookupShortcutOpens(key({ key: "/" }, document.body), true)).toBe(false);
  });

  it("opens on the physical K key with Ctrl or Meta, whatever letter the layout gives, also in a text field", () => {
    const field = document.createElement("textarea");
    expect(lookupShortcutOpens(key({ key: "κ", code: "KeyK", ctrlKey: true }, field), true)).toBe(true);
    expect(lookupShortcutOpens(key({ key: "k", code: "KeyK", metaKey: true }, field), false)).toBe(true);
    expect(lookupShortcutOpens(key({ key: "k", code: "KeyK" }, field), false)).toBe(false);
  });

  it("ignores the keys of a composition (IME, dead key) and a slash with a modifier", () => {
    expect(lookupShortcutOpens(key({ key: "/", isComposing: true }, document.body), false)).toBe(false);
    expect(lookupShortcutOpens(key({ key: "k", code: "KeyK", ctrlKey: true, isComposing: true }), false)).toBe(false);
    expect(lookupShortcutOpens(key({ key: "/", altKey: true }, document.body), false)).toBe(false);
  });
});
