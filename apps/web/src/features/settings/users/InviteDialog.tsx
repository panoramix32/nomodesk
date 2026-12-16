"use client";
// Invites a colleague (POST /users). The user is created even when no e-mail can be sent (SPEC §6, ADR-20): the dialog
// then says so plainly, and with mail disabled names the operator's `set-password` command instead of offering a resend.
// A second press while the request is pending sends nothing; an invitation nobody answered is never sent again by itself.
import type { InviteUserRequest, InviteUserResponse } from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, Checkbox, Dialog, Notice } from "@/components/ui";
import { WriteFailure } from "@/features/settings/categories/WriteFailure";
import { usePublicConfig } from "@/lib/config";
import { CreateCheck } from "./CreateCheck";
import { buildInvite, EMPTY_DRAFT, hasUserWithEmail, shellQuote } from "./form";
import { useInviteUser } from "./mutations";
import { fieldsOf, PersonFields } from "./PersonFields";
import { reloadUsers } from "./queries";
import { ResendInvite } from "./ResendInvite";
import { useGuardedCreate } from "./useGuardedCreate";
import { usePersonForm } from "./usePersonForm";

export function InviteDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("settingsUsers.invite");
  const toast = useToast();
  const queryClient = useQueryClient();
  const config = usePublicConfig();
  const invite = useInviteUser();
  const form = usePersonForm("invite", EMPTY_DRAFT);
  const [isAdmin, setIsAdmin] = useState(false);
  const [created, setCreated] = useState<{ response: InviteUserResponse; email: string } | null>(null);
  const mailOff = config.data?.mailEnabled === false;

  const write = useGuardedCreate<InviteUserRequest, InviteUserResponse>({
    send: (body) => invite.mutateAsync(body),
    verify: async (body) => hasUserWithEmail((await reloadUsers(queryClient)).users, body.email),
    fields: fieldsOf("invite"),
    onSuccess: (response, body) => {
      if (response.inviteSent) {
        toast.show(t("sent", { name: response.user.fullName }));
        onClose();
      } else {
        setCreated({ response, email: body.email });
      }
    },
    onFields: form.showCodes,
  });

  function submit() {
    if (write.pending || write.blocked) return;
    if (!form.validate()) return;
    void write.run(buildInvite(form.draft, isAdmin));
  }

  if (created) {
    return (
      <Dialog open onClose={onClose} title={t("createdTitle")}>
        <div className="usr-result" role="status">
          <p>
            <strong>{t("noMail", { name: created.response.user.fullName })}</strong>
          </p>
          {mailOff ? (
            <>
              <p>{t("mailOff")}</p>
              <pre className="usr-code">
                <code>{`node dist/cli/set-password.js ${shellQuote(created.email)}`}</code>
              </pre>
            </>
          ) : (
            <p>{t("mailFailed")}</p>
          )}
        </div>
        {mailOff ? null : <ResendInvite personId={created.response.user.id} />}
        <div className="usr-actions usr-foot">
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button variant="primary" onClick={onClose}>
            {t("close")}
          </Button>
        </div>
      </Dialog>
    );
  }

  const check = write.state && write.state.kind !== "refused" ? write.state : null;

  return (
    <Dialog open onClose={onClose} title={t("title")}>
      <form
        className="usr-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {mailOff ? (
          <Notice small>
            <p>{t("mailOffBefore")}</p>
          </Notice>
        ) : null}
        <PersonFields kind="invite" draft={form.draft} errors={form.errors} refs={form.refs} onChange={form.change} />
        <Checkbox label={t("admin")} checked={isAdmin} onChange={(event) => setIsAdmin(event.target.checked)} />
        {isAdmin ? <p className="small muted">{t("adminHint")}</p> : null}
        {write.state?.kind === "refused" ? (
          <WriteFailure error={write.state.error} retrying={write.pending} onRetry={submit} onDismiss={write.dismiss} />
        ) : null}
        {check ? (
          <CreateCheck
            subject="invite"
            state={check}
            pending={write.pending}
            onCheckAgain={() => void write.recheck()}
            onSendAgain={submit}
            onDone={onClose}
            onDismiss={write.dismiss}
          />
        ) : null}
        <div className="usr-actions">
          {check ? null : (
            <Button type="submit" variant="primary" aria-busy={write.pending || undefined}>
              {mailOff ? t("submitNoMail") : t("submit")}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
