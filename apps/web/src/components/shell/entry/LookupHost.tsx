"use client";
// Owns the one lookup palette of the signed-in shell and the ways to open it: the header button, the mobile menu and the
// keys ("/" and Ctrl+K / Cmd+K). The palette state lives here, so opening or closing it re-renders only this subtree.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { LookupPalette } from "@/features/lookup/LookupPalette";
import { useLookupShortcuts } from "@/features/lookup/useLookupShortcuts";

interface LookupControl {
  /** Opens the palette; `trigger` is the control to give the focus back to (default: what has the focus now). */
  open: (trigger?: HTMLElement | null) => void;
}

const LookupContext = createContext<LookupControl | null>(null);

export function useLookupControl(): LookupControl {
  const control = useContext(LookupContext);
  if (!control) throw new Error("useLookupControl must be used inside LookupHost");
  return control;
}

interface State {
  open: boolean;
  returnTo: HTMLElement | null;
}

const CLOSED: State = { open: false, returnTo: null };

export function LookupHost({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(CLOSED);
  const open = useCallback((trigger?: HTMLElement | null) => {
    const active = document.activeElement;
    const returnTo = trigger ?? (active instanceof HTMLElement && active !== document.body ? active : null);
    setState((current) => (current.open ? current : { open: true, returnTo }));
  }, []);
  const close = useCallback(() => setState(CLOSED), []);
  useLookupShortcuts(open);
  const control = useMemo(() => ({ open }), [open]);
  return (
    <LookupContext.Provider value={control}>
      {children}
      <LookupPalette open={state.open} returnTo={state.returnTo} onClose={close} />
    </LookupContext.Provider>
  );
}
