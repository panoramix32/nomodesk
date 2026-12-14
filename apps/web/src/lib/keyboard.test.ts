import { describe, expect, it } from "vitest";
import { hasCommandModifier, isEditableTarget, isSubmitChord } from "./keyboard";

describe("keyboard helpers", () => {
  it("knows which targets are fields", () => {
    expect(isEditableTarget(document.createElement("input"))).toBe(true);
    expect(isEditableTarget(document.createElement("textarea"))).toBe(true);
    expect(isEditableTarget(document.createElement("select"))).toBe(true);
    expect(isEditableTarget(document.createElement("button"))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  it("detects command modifiers", () => {
    expect(hasCommandModifier({ ctrlKey: true, metaKey: false, altKey: false })).toBe(true);
    expect(hasCommandModifier({ ctrlKey: false, metaKey: false, altKey: false })).toBe(false);
  });

  it("detects the save chord", () => {
    expect(isSubmitChord({ key: "Enter", ctrlKey: true, metaKey: false })).toBe(true);
    expect(isSubmitChord({ key: "Enter", ctrlKey: false, metaKey: true })).toBe(true);
    expect(isSubmitChord({ key: "Enter", ctrlKey: false, metaKey: false })).toBe(false);
    expect(isSubmitChord({ key: "a", ctrlKey: true, metaKey: false })).toBe(false);
  });
});
