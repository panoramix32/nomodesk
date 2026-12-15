"use client";
// Sends the invitation again. Safe to repeat (a new link replaces the old one), so a failure offers the same button again;
// a mail failure answers 500 and shows the generic text, never the server's message.
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button } from "@/components/ui";
import { WriteFailure } from "@/features/settings/categories/WriteFailure";
import { useResendInvite } from "./mutations";

export function ResendInvite({ personId }: { personId: string }) {
  const t = useTranslations("settingsUsers.resend");
  const resend = useResendInvite(personId);
  const [outcome, setOutcome] = useState<{ kind: "sent" } | { kind: "failed"; error: unknown } | null>(null);
  const sending = useRef(false);

  function send() {
    if (sending.current) return;
    sending.current = true;
    setOutcome(null);
    resend.mutate(undefined, {
      onSuccess: () => setOutcome({ kind: "sent" }),
      onError: (error) => setOutcome({ kind: "failed", error }),
      onSettled: () => {
        sending.current = false;
      },
    });
  }

  return (
    <div className="usr-resend">
      {outcome?.kind === "failed" ? (
        <WriteFailure
          error={outcome.error}
          retrying={resend.isPending}
          onRetry={send}
          onDismiss={() => setOutcome(null)}
        />
      ) : (
        <Button size="sm" aria-busy={resend.isPending || undefined} onClick={send}>
          {t("button")}
        </Button>
      )}
      <p className="small usr-status" role="status">
        {outcome?.kind === "sent" ? t("sent") : ""}
      </p>
    </div>
  );
}
