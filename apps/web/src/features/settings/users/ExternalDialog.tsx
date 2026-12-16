"use client";
// Adds or edits an external associate (no sign-in: no user, no password, no invitation). A create nobody answered is never
// repeated by itself (the associate may exist already); an edit is the same request again and may be retried.
import type { Person, SaveExternalRequest, UserListResponse } from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, Dialog } from "@/components/ui";
import { WriteFailure } from "@/features/settings/categories/WriteFailure";
import { CreateCheck } from "./CreateCheck";
import { buildExternal, countExternals, draftOf, EMPTY_DRAFT } from "./form";
import { useCreateExternal, useUpdateExternal } from "./mutations";
import { fieldsOf, PersonFields } from "./PersonFields";
import { classifyUserWrite } from "./problem";
import { reloadUsers, USERS_QUERY_KEY } from "./queries";
import { useGuardedCreate } from "./useGuardedCreate";
import { usePersonForm } from "./usePersonForm";

export function ExternalDialog({ person, onClose }: { person?: Person; onClose: () => void }) {
  return person ? <EditExternal person={person} onClose={onClose} /> : <AddExternal onClose={onClose} />;
}

function AddExternal({ onClose }: { onClose: () => void }) {
  const t = useTranslations("settingsUsers.external");
  const toast = useToast();
  const queryClient = useQueryClient();
  const create = useCreateExternal();
  const form = usePersonForm("external", EMPTY_DRAFT);
  // How many associates with this name and role the list held when the request left.
  const countBefore = useRef(0);

  const write = useGuardedCreate<SaveExternalRequest, Person>({
    send: (body) => create.mutateAsync(body),
    verify: async (body) => countExternals((await reloadUsers(queryClient)).externals, body) > countBefore.current,
    fields: fieldsOf("external"),
    onSuccess: (person) => {
      toast.show(t("added", { name: person.fullName }));
      onClose();
    },
    onFields: form.showCodes,
  });

  function submit() {
    if (write.pending || write.blocked) return;
    if (!form.validate()) return;
    const body = buildExternal(form.draft);
    countBefore.current = countExternals(
      queryClient.getQueryData<UserListResponse>(USERS_QUERY_KEY)?.externals ?? [],
      body,
    );
    void write.run(body);
  }

  const check = write.state && write.state.kind !== "refused" ? write.state : null;

  return (
    <Dialog open onClose={onClose} title={t("addTitle")}>
      <form
        className="usr-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <p className="small muted">{t("noSignIn")}</p>
        <PersonFields kind="external" draft={form.draft} errors={form.errors} refs={form.refs} onChange={form.change} />
        {write.state?.kind === "refused" ? (
          <WriteFailure error={write.state.error} retrying={write.pending} onRetry={submit} onDismiss={write.dismiss} />
        ) : null}
        {check ? (
          <CreateCheck
            subject="external"
            state={check}
            pending={write.pending}
            onCheckAgain={() => void write.recheck()}
            onSendAgain={submit}
            onDone={onClose}
            onDismiss={write.dismiss}
          />
        ) : null}
        <div className="usr-actions usr-foot">
          <Button onClick={onClose}>{t("cancel")}</Button>
          {check ? null : (
            <Button type="submit" variant="primary" aria-busy={write.pending || undefined}>
              {t("addSubmit")}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

function EditExternal({ person, onClose }: { person: Person; onClose: () => void }) {
  const t = useTranslations("settingsUsers.external");
  const toast = useToast();
  const update = useUpdateExternal(person.id);
  const form = usePersonForm("external", draftOf(person));
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const sending = useRef(false);

  function submit() {
    if (sending.current) return;
    if (!form.validate()) return;
    sending.current = true;
    setFailure(null);
    update.mutate(buildExternal(form.draft), {
      onSuccess: (saved) => {
        toast.show(t("saved", { name: saved.fullName }));
        onClose();
      },
      onError: (error) => {
        sending.current = false;
        const outcome = classifyUserWrite(error, fieldsOf("external"));
        if (outcome.kind === "fields") form.showCodes(outcome.codes);
        else setFailure({ error });
      },
    });
  }

  return (
    <Dialog open onClose={onClose} title={t("editTitle", { name: person.fullName })}>
      <form
        className="usr-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <PersonFields kind="external" draft={form.draft} errors={form.errors} refs={form.refs} onChange={form.change} />
        {failure ? (
          <WriteFailure
            error={failure.error}
            retrying={update.isPending}
            onRetry={submit}
            onDismiss={() => setFailure(null)}
          />
        ) : null}
        <div className="usr-actions usr-foot">
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button type="submit" variant="primary" aria-busy={update.isPending || undefined}>
            {t("editSubmit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
