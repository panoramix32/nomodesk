"use client";
// Toasts and the polite live region. `useToast().show(message, action?)` shows a short message (with an optional action
// such as "undo") at the bottom of the screen; `useAnnounce()(message)` speaks a message to screen readers only.
import { useTranslations } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui";

export interface ToastAction {
  label: string;
  onAction(): void;
}

export interface ToastApi {
  show(message: string, action?: ToastAction): void;
}

interface ToastState {
  id: number;
  message: string;
  action?: ToastAction;
}

const TOAST_MS = 5000;
const TOAST_WITH_ACTION_MS = 9000;

const ToastContext = createContext<ToastApi | null>(null);
const AnnounceContext = createContext<((message: string) => void) | null>(null);

// Outside a provider (an isolated component test) the hooks do nothing instead of throwing.
const NOOP_TOAST: ToastApi = { show() {} };
const NOOP_ANNOUNCE = () => {};

export function ToastProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("common");
  const [toast, setToast] = useState<ToastState | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const counter = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const speakTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      clearTimeout(toastTimer.current);
      clearTimeout(speakTimer.current);
    },
    [],
  );

  const dismiss = useCallback(() => {
    clearTimeout(toastTimer.current);
    setToast(null);
  }, []);

  const toastApi = useMemo<ToastApi>(
    () => ({
      show(message, action) {
        counter.current += 1;
        clearTimeout(toastTimer.current);
        setToast(action ? { id: counter.current, message, action } : { id: counter.current, message });
        toastTimer.current = setTimeout(() => setToast(null), action ? TOAST_WITH_ACTION_MS : TOAST_MS);
      },
    }),
    [],
  );

  const announce = useCallback((message: string) => {
    // Clear first so the same sentence twice in a row is still spoken twice.
    clearTimeout(speakTimer.current);
    setAnnouncement("");
    speakTimer.current = setTimeout(() => setAnnouncement(message), 30);
  }, []);

  return (
    <ToastContext.Provider value={toastApi}>
      <AnnounceContext.Provider value={announce}>
        {children}
        <div className="toast-region" aria-live="polite" aria-atomic="true">
          {toast ? (
            <div className="toast" key={toast.id}>
              <span>{toast.message}</span>
              {toast.action ? (
                <Button
                  variant="link"
                  onClick={() => {
                    toast.action?.onAction();
                    dismiss();
                  }}
                >
                  {toast.action.label}
                </Button>
              ) : null}
              <Button variant="link" aria-label={t("toast.dismiss")} onClick={dismiss}>
                {t("close")}
              </Button>
            </div>
          ) : null}
        </div>
        <div className="sr-only" role="status" aria-live="polite" data-testid="live-region">
          {announcement}
        </div>
      </AnnounceContext.Provider>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  return useContext(ToastContext) ?? NOOP_TOAST;
}

export function useAnnounce(): (message: string) => void {
  return useContext(AnnounceContext) ?? NOOP_ANNOUNCE;
}
