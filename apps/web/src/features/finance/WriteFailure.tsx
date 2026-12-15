"use client";
// The persistent alert of a failed write: it stays until the person acts, names what is known, and offers only the actions
// that are safe. A refusal and a confirmed absence offer "try again" (nothing was stored); a row found, or a check that could
// not run, offer no write at all (only a new check or closing the form).
import { isApiError } from "@nomodesk/api-client";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui";
import { useProblemText } from "@/features/new-client/useProblemText";
import type { WriteState } from "./useGuardedWrite";
import styles from "./finance.module.css";

export interface WriteFailureProps {
  state: WriteState;
  /** The sentences for "the row exists" and "the row is not there", filled with the number or the amount. */
  found: string;
  absent: string;
  onRetry: () => void;
  onRecheck: () => void;
  onDismiss: () => void;
  /** Leaves the form or dialog (after a row was found, or when the check cannot run). */
  onClose: () => void;
}

export function WriteFailure({ state, found, absent, onRetry, onRecheck, onDismiss, onClose }: WriteFailureProps) {
  const t = useTranslations("finance.failure");
  const errors = useTranslations("errors");
  const problems = useProblemText();
  if (!state) return null;

  if (state.kind === "checking") {
    return (
      <div className={styles.failure} role="status">
        <p>{t("checking")}</p>
      </div>
    );
  }

  const requestId = state.kind === "refused" && isApiError(state.error) ? state.error.requestId : "";
  const message =
    state.kind === "refused"
      ? (isApiError(state.error) ? problems.ofCode(state.error.code) : null) ?? t("generic")
      : state.kind === "found"
        ? found
        : state.kind === "absent"
          ? absent
          : t("unverified");

  return (
    <div className={styles.failure} role="alert">
      <p>{message}</p>
      {requestId ? <p className={styles.rid}>{errors("requestId", { id: requestId })}</p> : null}
      <div className={styles.failureActions}>
        {state.kind === "refused" || state.kind === "absent" ? (
          <>
            <Button variant="primary" size="sm" onClick={onRetry}>
              {t("retry")}
            </Button>
            <Button size="sm" onClick={onDismiss}>
              {t("dismiss")}
            </Button>
          </>
        ) : null}
        {state.kind === "unverified" ? (
          <>
            <Button variant="primary" size="sm" onClick={onRecheck}>
              {t("recheck")}
            </Button>
            <Button size="sm" onClick={onClose}>
              {t("close")}
            </Button>
          </>
        ) : null}
        {state.kind === "found" ? (
          <Button variant="primary" size="sm" onClick={onClose}>
            {t("close")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
