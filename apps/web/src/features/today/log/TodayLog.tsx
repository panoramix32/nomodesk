"use client";
// Writing an entry from the Today screen: the bar "what happened today?" opens the matter picker, the picker opens the composer on the
// chosen matter; the pen button of a step row opens the composer on its matter with "mark this step done" ticked. The
// state lives in TodayScreen (so a change of scope does not close the form); the composer keeps its own draft. Asking a
// second form to replace one with text in it goes through a confirmation, so nothing typed is dropped silently. A form
// that holds a draft when the screen is mounted again (it was left or redrawn without closing the form) opens again.
import type { RegisterLine, TodayAction } from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Dialog } from "@/components/ui";
import { Composer, type MatterHint } from "@/features/composer/Composer";
import { draftsOf, todayDraftKey } from "@/features/composer/drafts";
import { PenIcon } from "@/features/composer/icons";
import { MatterPicker } from "@/features/composer/MatterPicker";
import { useMe } from "@/lib/me";
import { useFreshEntry } from "../fresh";

export type LogState =
  { step: "closed" } | { step: "picking" } | { step: "writing"; matterId: string; hint: MatterHint; actionId?: string };

export interface TodayLogApi {
  state: LogState;
  openPicker: (opener?: HTMLElement | null) => void;
  /** The matter was picked from the list. */
  pick: (line: RegisterLine) => void;
  /** The pen button of a step row. */
  writeFor: (action: TodayAction, opener: HTMLElement) => void;
  /** "Change matter": back to the picker. */
  changeMatter: () => void;
  close: () => void;
  /** The open composer reports whether it holds something worth asking about. */
  setDirty: (dirty: boolean) => void;
  /** Id of a request waiting for the user's answer about the text in the open composer. */
  pending: LogState | null;
  confirmPending: () => void;
  keepWriting: () => void;
}

const TodayLogContext = createContext<TodayLogApi | null>(null);

export function useTodayLog(): TodayLogApi {
  const api = useContext(TodayLogContext);
  if (!api) throw new Error("useTodayLog outside TodayLogProvider");
  return api;
}

/** The state machine of the bar. `openOnMount` is true for `/today?log=1`: the picker opens and the query is dropped. */
export function useTodayLogState(openOnMount: boolean): TodayLogApi {
  const router = useRouter();
  const queryClient = useQueryClient();
  const person = useMe().data?.person.id;
  const [state, setState] = useState<LogState>(() => {
    const kept = draftsOf(queryClient).findToday(person);
    if (kept) {
      const { matterId, hint, actionId } = kept.meta;
      return { step: "writing", matterId, hint, ...(actionId ? { actionId } : {}) };
    }
    return openOnMount ? { step: "picking" } : { step: "closed" };
  });
  const [pending, setPending] = useState<LogState | null>(null);
  const dirty = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const consumed = useRef(false);

  // `/today?log=1` (the header link): open the picker once, then drop the query so the link works again next time.
  useEffect(() => {
    if (!openOnMount) {
      consumed.current = false;
      return;
    }
    if (consumed.current) return;
    consumed.current = true;
    setState((current) => (current.step === "closed" ? { step: "picking" } : current));
    router.replace("/today");
  }, [openOnMount, router]);

  // Focus returns to what opened the form (or to the bar) once it is closed.
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (state.step !== "closed" || !restoreFocus.current) return;
    restoreFocus.current = false;
    const target = opener.current?.isConnected ? opener.current : document.querySelector<HTMLElement>(".cbar");
    target?.focus();
  }, [state.step]);

  const request = useCallback((next: LogState) => {
    if (dirty.current) setPending(next);
    else {
      setState(next);
    }
  }, []);

  return useMemo<TodayLogApi>(
    () => ({
      state,
      pending,
      openPicker: (from) => {
        opener.current = from ?? null;
        setState({ step: "picking" });
      },
      pick: (line) =>
        request({
          step: "writing",
          matterId: line.id,
          hint: { code: line.code, title: line.title, clientName: line.clientShortName ?? line.clientName },
        }),
      writeFor: (action, from) => {
        opener.current = from;
        request({
          step: "writing",
          matterId: action.matterId,
          actionId: action.id,
          hint: {
            code: action.matterCode,
            title: action.matterTitle,
            clientName: action.clientShortName ?? action.clientName,
          },
        });
      },
      changeMatter: () => {
        dirty.current = false;
        setState({ step: "picking" });
      },
      close: () => {
        dirty.current = false;
        restoreFocus.current = true;
        setState({ step: "closed" });
      },
      setDirty: (value) => {
        dirty.current = value;
      },
      confirmPending: () => {
        dirty.current = false;
        // The form that is replaced was thrown away by the user's answer: its draft goes with it.
        if (state.step === "writing") draftsOf(queryClient).clear(todayDraftKey(state.matterId, state.actionId));
        if (pending) setState(pending);
        setPending(null);
      },
      keepWriting: () => setPending(null),
    }),
    [state, pending, request, queryClient],
  );
}

export function TodayLogProvider({ value, children }: { value: TodayLogApi; children: ReactNode }) {
  return <TodayLogContext.Provider value={value}>{children}</TodayLogContext.Provider>;
}

/** The bar, the picker or the composer, whichever step the user is at. `date` is the business date of the Today answer. */
export function LogBar({ date }: { date: string }) {
  const log = useTodayLog();
  const t = useTranslations("composer");
  const { markFresh } = useFreshEntry();
  const { state } = log;

  let body: ReactNode;
  if (state.step === "closed") {
    body = (
      <div className="composer composer-closed">
        <button
          type="button"
          className="cbar"
          data-testid="today-composer-open"
          onClick={(event) => log.openPicker(event.currentTarget)}
        >
          <PenIcon />
          {t("bar.today")}
        </button>
      </div>
    );
  } else if (state.step === "picking") {
    body = <MatterPicker onPick={log.pick} onCancel={log.close} />;
  } else {
    body = (
      <Composer
        key={`${state.matterId}:${state.actionId ?? ""}`}
        matterId={state.matterId}
        context="today"
        businessDate={date}
        matter={state.hint}
        {...(state.actionId ? { completeActionId: state.actionId } : {})}
        onDirtyChange={log.setDirty}
        onSaved={(event) => {
          markFresh(event.id);
          log.close();
        }}
        onCancel={log.close}
        onChangeMatter={log.changeMatter}
      />
    );
  }

  return (
    <>
      {body}
      <Dialog
        open={log.pending !== null}
        onClose={log.keepWriting}
        title={t("discard.title")}
        footer={
          <>
            <Button onClick={log.keepWriting}>{t("discard.keep")}</Button>
            <Button variant="primary" onClick={log.confirmPending}>
              {t("discard.confirm")}
            </Button>
          </>
        }
      >
        <p>{t("discard.body")}</p>
      </Dialog>
    </>
  );
}
