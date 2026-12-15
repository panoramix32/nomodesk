"use client";
// "/" and Ctrl+K / Cmd+K open the lookup from every signed-in screen. "/" only when no text field has the focus and no
// other modal dialog is open; the chord also works inside a text field. Keys of a composition (an IME, or a dead key
// such as the Greek tonos) never trigger anything.
import { useEffect, useRef } from "react";
import { hasCommandModifier, isEditableTarget } from "@/lib/keyboard";

const MODAL = '[role="dialog"][aria-modal="true"]';

function composing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229;
}

/** What a key press asks of the lookup: open it, or nothing. Exported for the unit test. */
export function lookupShortcutOpens(event: KeyboardEvent, modalOpen: boolean): boolean {
  if (composing(event)) return false;
  // The physical K key, whatever letter the keyboard layout puts on it (Greek κ, Latin k).
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === "KeyK") return true;
  return (
    event.key === "/" &&
    !hasCommandModifier(event) &&
    !event.defaultPrevented &&
    !isEditableTarget(event.target) &&
    !modalOpen
  );
}

export function useLookupShortcuts(onOpen: () => void): void {
  const open = useRef(onOpen);
  useEffect(() => {
    open.current = onOpen;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!lookupShortcutOpens(event, document.querySelector(MODAL) !== null)) return;
      event.preventDefault();
      open.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
}
