"use client";
// Edits a user: name, initials, role, office and hourly rate (only what changed is sent), and, apart from the form, the
// administrator flag and the account state. Taking either away asks first and says what happens. The office must keep
// one active administrator: for the last one these changes are not offered and the reason is written instead, and a
// 409 `people.last-admin` that still arrives (another admin changed in the meantime) is explained in place, with the
// stored values kept.
import type { UpdateUserRequest, User } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, Dialog } from "@/components/ui";
import { WriteFailure } from "@/features/settings/categories/WriteFailure";
import { usePublicConfig } from "@/lib/config";
import { buildUserPatch, draftOf, isLastActiveAdmin } from "./form";
import { useUpdateUser } from "./mutations";
import { fieldsOf, PersonFields } from "./PersonFields";
import { classifyUserWrite } from "./problem";
import { ResendInvite } from "./ResendInvite";
import { usePersonForm } from "./usePersonForm";

export type FlagChange = "demote" | "promote" | "deactivate" | "reactivate";

const CHANGE_BODY: Record<FlagChange, UpdateUserRequest> = {
  demote: { isAdmin: false },
  promote: { isAdmin: true },
  deactivate: { active: false },
  reactivate: { active: true },
};

export interface EditUserDialogProps {
  user: User;
  users: readonly User[];
  /** The signed-in person's id: changes to oneself say so. */
  selfId: string | undefined;
  onClose: () => void;
}

export function EditUserDialog({ user, users, selfId, onClose }: EditUserDialogProps) {
  const t = useTranslations("settingsUsers.edit");
  const toast = useToast();
  const config = usePublicConfig();
  const update = useUpdateUser(user.id, selfId);
  const form = usePersonForm("edit", draftOf(user));
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const [confirming, setConfirming] = useState<FlagChange | null>(null);
  const [lastAdmin, setLastAdmin] = useState(false);
  const sending = useRef(false);
  const self = user.id === selfId;
  const last = isLastActiveAdmin(users, user);
  // Unsaved edits block a flag change: the change is its own request and closes the dialog, so typed values would be lost.
  const dirty = JSON.stringify(form.draft) !== JSON.stringify(draftOf(user));
  // An invitee who never set a password lost the invitation on deactivation: reactivating needs a new one.
  const confirmKey = (change: FlagChange): FlagChange | "reactivateInvited" =>
    change === "reactivate" && user.invitePending ? "reactivateInvited" : change;

  function back() {
    setConfirming(null);
    setFailure(null);
    setLastAdmin(false);
  }

  function save() {
    if (sending.current) return;
    if (!form.validate()) return;
    const patch = buildUserPatch(user, form.draft);
    if (Object.keys(patch).length === 0) {
      onClose();
      return;
    }
    sending.current = true;
    setFailure(null);
    update.mutate(patch, {
      onSuccess: (saved) => {
        toast.show(t("saved", { name: saved.fullName }));
        onClose();
      },
      onError: (error) => {
        sending.current = false;
        const outcome = classifyUserWrite(error, fieldsOf("edit"));
        if (outcome.kind === "fields") form.showCodes(outcome.codes);
        else setFailure({ error });
      },
    });
  }

  function applyChange(change: FlagChange) {
    if (sending.current) return;
    sending.current = true;
    setFailure(null);
    setLastAdmin(false);
    update.mutate(CHANGE_BODY[change], {
      onSuccess: (saved) => {
        toast.show(t(`done.${change}`, { name: saved.fullName }));
        if (change === "reactivate" && saved.invitePending) {
          // Back to the user, where the new invitation is offered.
          sending.current = false;
          back();
          return;
        }
        onClose();
      },
      onError: (error) => {
        sending.current = false;
        const outcome = classifyUserWrite(error, []);
        if (outcome.kind === "lastAdmin") setLastAdmin(true);
        else setFailure({ error });
      },
    });
  }

  if (confirming) {
    return (
      // Escape (and the close control) on this step go back to the user, not out of the whole dialog.
      <Dialog
        key="confirm"
        open
        onClose={back}
        title={t(`confirm.${confirmKey(confirming)}.title`, { name: user.fullName })}
      >
        <div className="usr-confirm">
          <ul className="usr-consequences">
            {(t.raw(`confirm.${confirmKey(confirming)}.points`) as string[]).map((point) => (
              <li key={point}>{point}</li>
            ))}
            {self && (confirming === "demote" || confirming === "deactivate") ? (
              <li>{t(`confirm.${confirming}.self`)}</li>
            ) : null}
          </ul>
          {lastAdmin ? (
            <p className="usr-fail" role="alert">
              {t("lastAdmin")}
            </p>
          ) : null}
          {failure ? (
            <WriteFailure
              error={failure.error}
              retrying={update.isPending}
              onRetry={() => applyChange(confirming)}
              onDismiss={() => setFailure(null)}
            />
          ) : null}
          <div className="usr-actions usr-foot">
            <Button onClick={back}>{t("confirm.back")}</Button>
            {lastAdmin ? null : (
              <Button
                variant="primary"
                aria-busy={update.isPending || undefined}
                onClick={() => applyChange(confirming)}
              >
                {t(`confirm.${confirming}.button`)}
              </Button>
            )}
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog key="edit" open onClose={onClose} title={t("title", { name: user.fullName })}>
      {user.email ? (
        <p className="small muted">
          {t("email")} <span className="usr-email">{user.email}</span>
        </p>
      ) : null}
      <form
        className="usr-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <PersonFields kind="edit" draft={form.draft} errors={form.errors} refs={form.refs} onChange={form.change} />
        {failure ? (
          <WriteFailure
            error={failure.error}
            retrying={update.isPending}
            onRetry={save}
            onDismiss={() => setFailure(null)}
          />
        ) : null}
        <div className="usr-actions usr-foot">
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button type="submit" variant="primary" aria-busy={update.isPending || undefined}>
            {t("submit")}
          </Button>
        </div>
      </form>
      <section className="usr-flags" aria-labelledby={`flags-${user.id}`}>
        <h3 id={`flags-${user.id}`}>{t("flags.title")}</h3>
        <p className="small">
          {user.isAdmin ? t("flags.isAdmin") : t("flags.notAdmin")}{" "}
          {user.active ? t("flags.isActive") : t("flags.notActive")}
        </p>
        {last ? (
          <p className="small usr-note">{t("lastAdminNotOffered")}</p>
        ) : dirty ? (
          <p className="small usr-note">{t("flags.saveFirst")}</p>
        ) : (
          <div className="usr-actions">
            {user.active ? (
              <Button size="sm" onClick={() => setConfirming(user.isAdmin ? "demote" : "promote")}>
                {user.isAdmin ? t("flags.demote") : t("flags.promote")}
              </Button>
            ) : null}
            <Button size="sm" onClick={() => setConfirming(user.active ? "deactivate" : "reactivate")}>
              {user.active ? t("flags.deactivate") : t("flags.reactivate")}
            </Button>
          </div>
        )}
        {user.invitePending && user.active && config.data?.mailEnabled === true ? (
          <>
            <p className="small">{t("invitePending")}</p>
            <ResendInvite personId={user.id} />
          </>
        ) : null}
        {user.invitePending && config.data?.mailEnabled === false ? (
          <p className="small">{t("invitePendingNoMail")}</p>
        ) : null}
      </section>
    </Dialog>
  );
}
