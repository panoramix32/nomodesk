"use client";
// The irreversible deletion of a client (S-WEB-22, SPEC 11.2). The dialog names everything that goes and the one thing
// that stays, says it cannot be undone and offers the export first. The delete button works only once the client's
// exact name is typed (see names.ts). A request without a definite answer is never repeated by itself: the client is
// read again, and only a client that is still there gets an explicit "try again". While a request runs the dialog
// cannot be closed.
import type { Client, ClientCardResponse } from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useId, useRef, useState, type FormEvent, type MutableRefObject } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, Dialog, Field, TextInput } from "@/components/ui";
import { clientCardKey } from "@/features/client/queries";
import { api } from "@/lib/api";
import { DownloadStatus } from "./DownloadStatus";
import { WarningIcon } from "./icons";
import { confirmValue, matchesClientName } from "./names";
import { classifyClientCheck, classifyDeleteFailure } from "./outcome";
import { purgeAfterClientDeletion } from "./purge";
import type { FileDownload } from "./useFileDownload";
import styles from "./privacy.module.css";

type CodeTexts = ((key: string) => string) & { has(key: string): boolean };

/** idle: nothing sent or a definite refusal shown; deleting / checking: a request runs; notDeleted: the re-read found
 *  the client, a new attempt is offered; unverified: the re-read failed too, only a new check is offered. */
type Phase = "idle" | "deleting" | "checking" | "notDeleted" | "unverified";

export interface DeleteClientDialogProps {
  client: Client;
  /** The card the page already holds (for the counts); no request is made for it. */
  card: ClientCardResponse | undefined;
  /** The export of the same client, shared with the card section. */
  exporter: FileDownload;
  /** The signed-in person (drafts on the client's matters belong to a person). */
  ownerId: string | undefined;
  /**
   * Set to this client's id once an attempt to delete it ended without a definite answer. It lives in the owner of the
   * dialog, so it survives closing and reopening: a 404 on a later request then means that attempt deleted the client.
   */
  unknownOutcomeRef: MutableRefObject<string | null>;
  onClose: () => void;
  /** The client is gone; the caches have been purged. */
  onDeleted: (matterIds: string[]) => void;
}

export function DeleteClientDialog({
  client,
  card,
  exporter,
  ownerId,
  unknownOutcomeRef,
  onClose,
  onDeleted,
}: DeleteClientDialogProps) {
  const t = useTranslations("privacy");
  const codes = useTranslations("errors.codes") as unknown as CodeTexts;
  const errorsNs = useTranslations("errors");
  const toast = useToast();
  const queryClient = useQueryClient();
  const formId = useId();

  const [typed, setTyped] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [refusal, setRefusal] = useState<{ codeKey: string; requestId: string } | null>(null);
  const inFlight = useRef(false);
  /** An earlier attempt ended without a definite answer: a 404 now means that attempt deleted the client. */
  const hadUnknown = () => unknownOutcomeRef.current === client.id;

  const matterIds = card ? [...card.activeMatters, ...card.archivedMatters].map((matter) => matter.id) : [];
  const matches = matchesClientName(typed, client.name);
  const busy = phase === "deleting" || phase === "checking";
  const blocked = busy || phase === "unverified";

  function succeed() {
    purgeAfterClientDeletion(queryClient, { clientId: client.id, matterIds, ownerId });
    // The toast region is a polite live region: the sentence is spoken from there, so it is not announced a second time.
    toast.show(t("delete.done"));
    onDeleted(matterIds);
  }

  async function check() {
    setPhase("checking");
    let outcome;
    try {
      await api.request("clientCard", { params: { clientId: client.id } });
      outcome = classifyClientCheck({ ok: true });
    } catch (error) {
      outcome = classifyClientCheck({ ok: false, error });
    }
    if (outcome === "gone") {
      succeed();
      return;
    }
    setPhase(outcome === "present" ? "notDeleted" : "unverified");
  }

  async function remove() {
    inFlight.current = true;
    setPhase("deleting");
    setRefusal(null);
    setFieldError(null);
    try {
      await api.request("clientDelete", {
        params: { clientId: client.id },
        body: { confirmName: confirmValue(typed) },
      });
      succeed();
    } catch (error) {
      const failure = classifyDeleteFailure(error);
      if (failure.kind === "unknown") {
        unknownOutcomeRef.current = client.id;
        await check();
      } else if (failure.kind === "refused" && failure.codeKey === "not_found" && hadUnknown()) {
        succeed();
      } else if (failure.kind === "mismatch") {
        setFieldError(codes("client_confirm_name_mismatch"));
        setPhase("idle");
      } else {
        setRefusal({ codeKey: failure.codeKey, requestId: failure.requestId });
        setPhase("idle");
      }
    } finally {
      inFlight.current = false;
    }
  }

  async function checkAgain() {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      await check();
    } finally {
      inFlight.current = false;
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    // Enter in the field lands here as well: nothing is sent unless the exact name is typed and nothing else runs.
    event.preventDefault();
    if (inFlight.current || blocked) return;
    if (!matches) {
      setFieldError(t("delete.mismatch"));
      return;
    }
    void remove();
  }

  function close() {
    if (inFlight.current || busy) return;
    // After an outcome that stayed unknown the card on the page is read again, so it shows what really exists.
    if (hadUnknown()) void queryClient.invalidateQueries({ queryKey: clientCardKey(client.id), exact: true });
    onClose();
  }

  const active = card?.activeMatters.length ?? 0;
  const archived = card?.archivedMatters.length ?? 0;
  const refusalText = refusal && codes.has(refusal.codeKey) ? codes(refusal.codeKey) : "";
  const exporting = exporter.state.status === "busy";

  return (
    <Dialog
      open
      onClose={close}
      title={t("delete.title")}
      footer={
        <div className={styles.confirmBlock}>
          <div aria-live="polite" className={styles.status}>
            {phase === "checking" ? t("delete.checkingNote") : null}
          </div>
          {phase === "notDeleted" ? (
            <div role="alert" className={styles.failure}>
              {t("delete.notDeleted")}
            </div>
          ) : null}
          {phase === "unverified" ? (
            <div role="alert" className={styles.failure}>
              {t("delete.unverified")}
            </div>
          ) : null}
          {refusal ? (
            <div role="alert" className={styles.failure}>
              <strong>{t("delete.failed")}</strong> {refusalText ? <span>{refusalText}</span> : null}
              {refusal.requestId ? (
                <span className={styles.requestId}>{errorsNs("requestId", { id: refusal.requestId })}</span>
              ) : null}
            </div>
          ) : null}
          <form id={formId} onSubmit={submit} noValidate>
            <Field
              label={t("delete.label")}
              hint={
                <>
                  {t("delete.hint")}
                  <span className={styles.nameToType}>{client.name}</span>
                </>
              }
              error={fieldError}
            >
              <TextInput
                value={typed}
                onChange={(event) => {
                  setTyped(event.target.value);
                  if (fieldError) setFieldError(null);
                }}
                readOnly={busy}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
              />
            </Field>
          </form>
          <div className={styles.confirmButtons}>
            <Button onClick={close} aria-disabled={busy || undefined}>
              {t("delete.cancel")}
            </Button>
            {phase === "unverified" ? (
              <Button onClick={() => void checkAgain()}>{t("delete.checkAgain")}</Button>
            ) : null}
            <Button
              type="submit"
              form={formId}
              variant="primary"
              className={styles.confirmButton}
              disabled={!matches}
              aria-disabled={(matches && blocked) || undefined}
            >
              <WarningIcon className={styles.icon} />
              {phase === "deleting"
                ? t("delete.deleting")
                : phase === "checking"
                  ? t("delete.checking")
                  : phase === "notDeleted"
                    ? t("delete.retry")
                    : t("delete.confirm")}
            </Button>
          </div>
        </div>
      }
    >
      <p>{t("delete.intro", { name: client.name })}</p>
      {card ? (
        <p className={styles.matterCount}>
          {t("delete.items.matters", { count: active + archived, active, archived })}
        </p>
      ) : null}
      <details className={styles.details}>
        <summary>{t("delete.detailsSummary")}</summary>
        <ul className={styles.deleteList}>
          <li>{t("delete.items.steps")}</li>
          <li>{t("delete.items.events")}</li>
          <li>{t("delete.items.links")}</li>
          <li>{t("delete.items.files")}</li>
          <li>{t("delete.items.finance")}</li>
          <li>{t("delete.items.client")}</li>
        </ul>
      </details>
      <p className={styles.remains}>{t("delete.remains")}</p>
      <p className={styles.cannotUndo}>
        <WarningIcon className={styles.icon} />
        {t("delete.cannotUndo")}
      </p>

      <div className={styles.exportFirst}>
        <p>{t("delete.exportFirst")}</p>
        <p className={styles.warning}>{t("export.warning")}</p>
        <Button
          size="sm"
          onClick={() => {
            // aria-disabled does not stop a click: nothing is started while a deletion request runs.
            if (busy) return;
            void exporter.start();
          }}
          aria-disabled={exporting || busy || undefined}
        >
          {t("export.action")}
        </Button>
        <DownloadStatus state={exporter.state} texts="export" />
      </div>
    </Dialog>
  );
}
