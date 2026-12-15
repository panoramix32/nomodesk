"use client";
// Shown after a create nobody answered: the form read the list again and says whether the category is there. Saving again is
// always the person's own, explicit choice.
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui";

export type Check = { phase: "checking" } | { phase: "found" } | { phase: "none" } | { phase: "failed" };

export interface UnknownOutcomeProps {
  check: Check;
  onCheckAgain: () => void;
  onSaveAgain: () => void;
  /** The category is on the list: nothing left to do. */
  onDone: () => void;
  onDismiss: () => void;
}

export function UnknownOutcome({ check, onCheckAgain, onSaveAgain, onDone, onDismiss }: UnknownOutcomeProps) {
  const t = useTranslations("settings.unknown");
  return (
    <div className="set-fail" role="alert">
      <p>
        <strong>{t("title")}</strong> {t("body")}
      </p>
      {check.phase === "checking" ? <p>{t("checking")}</p> : null}
      {check.phase === "failed" ? <p>{t("checkFailed")}</p> : null}
      {check.phase === "found" ? <p>{t("found")}</p> : null}
      {check.phase === "none" ? <p>{t("none")}</p> : null}
      <div className="set-fail-actions">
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
          </>
        )}
        {check.phase === "found" ? null : (
          <Button variant="link" size="sm" onClick={onDismiss}>
            {t("dismiss")}
          </Button>
        )}
      </div>
    </div>
  );
}
