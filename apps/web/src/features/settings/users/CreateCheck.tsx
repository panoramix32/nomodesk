"use client";
// Shown after a create nobody answered (an invitation, an external associate): the list was read again and this says whether
// the entry is there. Sending again is always the person's own, explicit choice, and only after a confirmed absence.
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui";
import type { CreateState } from "./useGuardedCreate";

export interface CreateCheckProps {
  subject: "invite" | "external";
  state: Extract<NonNullable<CreateState>, { kind: "checking" | "found" | "absent" | "unverified" }>;
  pending: boolean;
  onCheckAgain: () => void;
  onSendAgain: () => void;
  onDone: () => void;
  onDismiss: () => void;
}

export function CreateCheck({
  subject,
  state,
  pending,
  onCheckAgain,
  onSendAgain,
  onDone,
  onDismiss,
}: CreateCheckProps) {
  const t = useTranslations(`settingsUsers.unknown.${subject}`);
  const common = useTranslations("settingsUsers.unknown");
  return (
    <div className="usr-fail" role="alert">
      <p>
        <strong>{t("title")}</strong> {common("body")}
      </p>
      {state.kind === "checking" ? <p>{common("checking")}</p> : null}
      {state.kind === "unverified" ? <p>{common("checkFailed")}</p> : null}
      {state.kind === "found" ? <p>{t("found")}</p> : null}
      {state.kind === "absent" ? <p>{t("absent")}</p> : null}
      <div className="usr-fail-actions">
        {state.kind === "found" ? (
          <Button size="sm" onClick={onDone}>
            {common("done")}
          </Button>
        ) : null}
        {state.kind === "unverified" ? (
          <Button size="sm" onClick={onCheckAgain}>
            {common("checkAgain")}
          </Button>
        ) : null}
        {state.kind === "absent" ? (
          <>
            <Button size="sm" aria-busy={pending || undefined} onClick={onSendAgain}>
              {t("sendAgain")}
            </Button>
            <Button variant="link" size="sm" onClick={onDismiss}>
              {common("dismiss")}
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}
