"use client";
// Two panels the editor keeps on screen until the person acts: a refused save (with retry and dismiss; the sentence is the
// catalogue text of the problem code, never the text of an exception) and the outcome nobody knows after a create that got
// no answer (the editor reads the list again and says whether the template is there; saving again is the person's own choice).
import { isApiError } from "@nomodesk/api-client";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "@/components/ui";
import { useProblemText } from "@/features/new-client/useProblemText";

export interface FailureProps {
  /** What was being attempted: the key under `failure.what` (`save`, `review`, `archive`). */
  what: "save" | "review" | "archive";
  error: unknown;
  retrying?: boolean;
  onRetry: () => void;
  onDismiss: () => void;
}

export function Failure({ what, error, retrying = false, onRetry, onDismiss }: FailureProps) {
  const t = useTranslations("settingsTemplates.failure");
  const problems = useProblemText();
  const message = isApiError(error) ? (problems.ofCode(error.code) ?? t("generic")) : t("generic");
  const requestId = isApiError(error) ? error.requestId : "";
  return (
    <div className="tp-fail" role="alert">
      <p>
        <strong>{t(`what.${what}`)}</strong> {message}
        {requestId ? <> {t("requestId", { id: requestId })}</> : null}
      </p>
      <div className="tp-fail-actions">
        <Button size="sm" aria-busy={retrying || undefined} onClick={onRetry}>
          {t("retry")}
        </Button>
        <Button variant="link" size="sm" onClick={onDismiss}>
          {t("dismiss")}
        </Button>
      </div>
    </div>
  );
}

export type Check = { phase: "checking" } | { phase: "found" } | { phase: "none" } | { phase: "failed" };

export interface UnknownOutcomeProps {
  check: Check;
  onCheckAgain: () => void;
  onSaveAgain: () => void;
  /** The template is on the list: nothing left to do. */
  onDone: () => void;
  onDismiss: () => void;
}

export function UnknownOutcome({ check, onCheckAgain, onSaveAgain, onDone, onDismiss }: UnknownOutcomeProps) {
  const t = useTranslations("settingsTemplates.unknown");
  return (
    <div className="tp-fail" role="alert">
      <p>
        <strong>{t("title")}</strong> {t("body")}
      </p>
      {check.phase === "checking" ? <p>{t("checking")}</p> : null}
      {check.phase === "failed" ? <p>{t("checkFailed")}</p> : null}
      {check.phase === "found" ? <p>{t("found")}</p> : null}
      {check.phase === "none" ? <p>{t("none")}</p> : null}
      <div className="tp-fail-actions">
        {check.phase === "found" ? (
          <Button size="sm" onClick={onDone}>
            {t("done")}
          </Button>
        ) : (
          <>
            {check.phase === "failed" ? (
              <Button size="sm" onClick={onCheckAgain}>
                {t("checkAgain")}
              </Button>
            ) : null}
            <Button size="sm" disabled={check.phase === "checking"} onClick={onSaveAgain}>
              {t("saveAgain")}
            </Button>
            <Button variant="link" size="sm" onClick={onDismiss}>
              {t("dismiss")}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

// Used by the stale and archived panels of the editor.
export function ConflictPanel({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children: ReactNode;
}) {
  return (
    <div className="tp-fail" role="alert" tabIndex={-1} data-conflict="">
      <p>
        <strong>{title}</strong> {body}
      </p>
      <div className="tp-fail-actions">{children}</div>
    </div>
  );
}
