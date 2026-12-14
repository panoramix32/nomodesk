"use client";
import { useTranslations } from "next-intl";
import { describeProblem } from "@/lib/problems";
import { Button } from "./Button";
import { cx } from "./cx";

export interface ErrorStateProps {
  /** The failure (an ApiError, or anything else). Only its problem code and request id are used, never its message. */
  error?: unknown;
  /** Request id to show when it does not come from `error` (for example the digest of a server render error). */
  requestId?: string;
  /** Shown as "error code" instead of a request id (render errors carry a digest, not a request id). */
  digest?: string;
  /** Adds the "try again" button. */
  onRetry?: () => void;
  retrying?: boolean;
  /** `h1` when the state is the whole page, `h2` inside a screen. */
  heading?: "h1" | "h2";
  className?: string;
}

/**
 * What the user sees when something failed: a short Greek title, one sentence chosen from the problem code (or a generic
 * one), the request id for support, and a retry button. It never shows an exception message, a stack or a component name.
 */
export function ErrorState({
  error,
  requestId,
  digest,
  onRetry,
  retrying = false,
  heading = "h2",
  className,
}: ErrorStateProps) {
  const t = useTranslations("errors");
  // Problem codes are data, not literals, so this translator is looked up by a runtime key.
  const codes = useTranslations("errors.codes") as unknown as ((key: string) => string) & { has(key: string): boolean };
  const view = describeProblem(error);
  const text = view.codeKey && codes.has(view.codeKey) ? codes(view.codeKey) : t("generic");
  const id = requestId || view.requestId;
  const Heading = heading;
  return (
    <div className={cx("errstate", className)} role="alert">
      <Heading>{t("title")}</Heading>
      <p>{text}</p>
      {id ? (
        <p className="rid">{t("requestId", { id })}</p>
      ) : digest ? (
        <p className="rid">{t("digest", { id: digest })}</p>
      ) : null}
      {onRetry ? (
        <div className="actions">
          <Button variant="primary" onClick={onRetry} disabled={retrying}>
            {t("retry")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
