"use client";
// A failed write that stays on screen until the person retries or dismisses it. The text is the catalogue sentence of the
// problem code; the message of an exception is never shown.
import { isApiError } from "@nomodesk/api-client";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui";
import { useProblemText } from "@/features/new-client/useProblemText";

export interface WriteFailureProps {
  error: unknown;
  onRetry: () => void;
  onDismiss: () => void;
  retrying?: boolean;
}

export function WriteFailure({ error, onRetry, onDismiss, retrying = false }: WriteFailureProps) {
  const t = useTranslations("settings.failure");
  const problems = useProblemText();
  const message = isApiError(error) ? (problems.ofCode(error.code) ?? t("generic")) : t("generic");
  const requestId = isApiError(error) ? error.requestId : "";
  return (
    <div className="set-fail" role="alert">
      <p>
        <strong>{t("title")}</strong> {message}
        {requestId ? <> {t("requestId", { id: requestId })}</> : null}
      </p>
      <div className="set-fail-actions">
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
