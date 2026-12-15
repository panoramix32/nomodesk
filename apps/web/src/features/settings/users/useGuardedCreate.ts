"use client";
// One create (an invitation, an external associate) with the two guards this section owes the person:
//  - two presses send one request (a ref set before the first await, not a state that renders late);
//  - a create that got no answer (network failure, server fault, unreadable answer) is NEVER sent again by the screen: the
//    person may exist already and a second request would make a duplicate. The list is read again, the person is told
//    whether the entry is there, and only a confirmed absence offers another attempt, which the person starts.
import type { ApiError } from "@nomodesk/api-client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PersonField } from "./form";
import { classifyUserWrite, type FieldCodes } from "./problem";

export type CreateState =
  | null
  | { kind: "refused"; error: ApiError | null }
  | { kind: "checking" }
  | { kind: "found" }
  | { kind: "absent" }
  | { kind: "unverified" };

export interface GuardedCreateOptions<B, R> {
  send: (body: B) => Promise<R>;
  /** Reads the list again and says whether the entry is in it. May throw: the outcome is then "unverified". */
  verify: (body: B) => Promise<boolean>;
  fields: readonly PersonField[];
  onSuccess: (result: R, body: B) => void;
  onFields: (codes: FieldCodes) => void;
}

export interface GuardedCreate<B> {
  state: CreateState;
  pending: boolean;
  /** True while the screen must not send: the check runs, could not run, or found the entry. */
  blocked: boolean;
  run: (body: B) => Promise<void>;
  recheck: () => Promise<void>;
  /** Clears a refusal or a confirmed absence (the form keeps what was typed). */
  dismiss: () => void;
}

const BLOCKING = new Set(["checking", "unverified", "found"]);

export function useGuardedCreate<B, R>(options: GuardedCreateOptions<B, R>): GuardedCreate<B> {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const sending = useRef(false);
  const blocked = useRef(false);
  const last = useRef<B | null>(null);
  const [pending, setPending] = useState(false);
  const [state, setStateValue] = useState<CreateState>(null);

  const put = useCallback((next: CreateState) => {
    blocked.current = next !== null && BLOCKING.has(next.kind);
    setStateValue(next);
  }, []);

  const check = useCallback(
    async (body: B) => {
      put({ kind: "checking" });
      try {
        put({ kind: (await latest.current.verify(body)) ? "found" : "absent" });
      } catch {
        put({ kind: "unverified" });
      }
    },
    [put],
  );

  const run = useCallback(
    async (body: B) => {
      if (sending.current || blocked.current) return;
      sending.current = true;
      setPending(true);
      put(null);
      last.current = body;
      try {
        const result = await latest.current.send(body);
        // The form is leaving: `sending` stays set, so a late second press still sends nothing.
        latest.current.onSuccess(result, body);
        return;
      } catch (error) {
        const outcome = classifyUserWrite(error, latest.current.fields);
        if (outcome.kind === "unknown") await check(body);
        else if (outcome.kind === "fields") latest.current.onFields(outcome.codes);
        else put({ kind: "refused", error: outcome.kind === "refused" ? outcome.error : null });
      }
      sending.current = false;
      setPending(false);
    },
    [check, put],
  );

  const recheck = useCallback(async () => {
    const previous = last.current;
    if (previous === null || blocked.current === false || state?.kind === "checking") return;
    await check(previous);
  }, [check, state?.kind]);

  const dismiss = useCallback(() => {
    if (blocked.current) return;
    put(null);
  }, [put]);

  return { state, pending, blocked: state !== null && BLOCKING.has(state.kind), run, recheck, dismiss };
}
