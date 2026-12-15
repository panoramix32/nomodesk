"use client";
// One write of money (record an invoice, record a payment) with the two guards this screen owes the person:
//  - two presses send one request (a ref, set before the first await, not a state that renders late);
//  - a write that got no answer (network failure, server fault, unreadable answer) is NEVER sent again by the screen: the
//    row may exist already and a second one would count the money twice. The list is read again, the person is told whether
//    the row is there, and only a confirmed absence offers another attempt, which the person starts.
import type { ApiError } from "@nomodesk/api-client";
import { useCallback, useEffect, useRef, useState } from "react";
import { classifyWrite, type FieldCodes, type FieldKey } from "./problems";

export type WriteState =
  | null
  | { kind: "refused"; error: ApiError | null }
  | { kind: "checking" }
  | { kind: "found" }
  | { kind: "absent" }
  | { kind: "unverified" };

export interface GuardedWriteOptions<B, R, C> {
  send: (body: B) => Promise<R>;
  /** Reads the list again and says whether the write is in it. May throw: the outcome is then "unverified". */
  verify: (body: B, context: C) => Promise<boolean>;
  paths: Record<string, FieldKey>;
  onSuccess: (result: R, body: B) => void;
  onFields: (codes: FieldCodes) => void;
}

export interface GuardedWrite<B, C> {
  state: WriteState;
  pending: boolean;
  /** True while the screen must not send: the check runs, could not run, or found the row. */
  blocked: boolean;
  run: (body: B, context: C) => Promise<void>;
  recheck: () => Promise<void>;
  /** Clears a refusal or a confirmed absence (the form keeps what was typed). */
  dismiss: () => void;
}

const BLOCKING = new Set(["checking", "unverified", "found"]);

export function useGuardedWrite<B, R, C = undefined>(options: GuardedWriteOptions<B, R, C>): GuardedWrite<B, C> {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const sending = useRef(false);
  const blocked = useRef(false);
  const last = useRef<{ body: B; context: C } | null>(null);
  const [pending, setPending] = useState(false);
  const [state, setStateValue] = useState<WriteState>(null);

  const put = useCallback((next: WriteState) => {
    blocked.current = next !== null && BLOCKING.has(next.kind);
    setStateValue(next);
  }, []);

  const check = useCallback(
    async (body: B, context: C) => {
      put({ kind: "checking" });
      try {
        put({ kind: (await latest.current.verify(body, context)) ? "found" : "absent" });
      } catch {
        put({ kind: "unverified" });
      }
    },
    [put],
  );

  const run = useCallback(
    async (body: B, context: C) => {
      if (sending.current || blocked.current) return;
      sending.current = true;
      setPending(true);
      put(null);
      last.current = { body, context };
      try {
        const result = await latest.current.send(body);
        // The screen is leaving: `sending` stays set, so a late second press still sends nothing.
        latest.current.onSuccess(result, body);
        return;
      } catch (error) {
        const outcome = classifyWrite(error, latest.current.paths);
        if (outcome.kind === "unknown") await check(body, context);
        else if (outcome.kind === "fields") latest.current.onFields(outcome.codes);
        else put({ kind: "refused", error: outcome.error });
      }
      sending.current = false;
      setPending(false);
    },
    [check, put],
  );

  const recheck = useCallback(async () => {
    const previous = last.current;
    if (!previous || state?.kind === "checking") return;
    await check(previous.body, previous.context);
  }, [check, state?.kind]);

  const dismiss = useCallback(() => {
    if (blocked.current) return;
    put(null);
  }, [put]);

  return { state, pending, blocked: state !== null && BLOCKING.has(state.kind), run, recheck, dismiss };
}
