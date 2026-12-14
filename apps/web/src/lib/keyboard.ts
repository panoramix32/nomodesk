// Small keyboard helpers shared by the shortcuts (lookup palette, composer, dialogs).

const EDITABLE = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/** True when the event target is a field the user may be typing in (a bare-key shortcut must not fire there). */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (EDITABLE.has(target.tagName)) return true;
  if (target.isContentEditable === true) return true;
  const attr = target.getAttribute("contenteditable");
  return attr === "" || attr === "true" || attr === "plaintext-only";
}

/** True when Ctrl, Meta or Alt is held (a plain key such as "/" has none of them). */
export function hasCommandModifier(event: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey">): boolean {
  return event.ctrlKey || event.metaKey || event.altKey;
}

/** The "save" chord of long forms: Ctrl/Cmd + Enter. */
export function isSubmitChord(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey">): boolean {
  return event.key === "Enter" && (event.ctrlKey || event.metaKey);
}
