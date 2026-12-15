"use client";
// The panel and the confirmation of a chain edit whose version is stale. The default action keeps the live steps and applies
// only the user's own edits on them. Saving the user's list as it is can delete or overwrite what a colleague did, so it asks
// first and names every removal and overwrite.
import { formatDate, type Chain } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { Button, Dialog } from "@/components/ui";
import type { FieldChange, FieldValue, StaleDiff } from "./stale";

export interface StalePanelProps {
  chain: Chain;
  diff: StaleDiff;
  loading: boolean;
  sending: boolean;
  ownerName: (personId: string) => string | undefined;
  onReapply: () => void;
  onDiscard: () => void;
  onSaveAsIs: () => void;
}

function useFormat(ownerName: (personId: string) => string | undefined) {
  const t = useTranslations("steps.editor");
  return (change: Pick<FieldChange, "field">, value: FieldValue): string => {
    if (change.field === "date") return typeof value === "string" ? formatDate(value) : t("stale.noDate");
    if (change.field === "owner") return (typeof value === "string" ? ownerName(value) : undefined) ?? t("otherOwner");
    if (change.field === "deadline") return value ? t("stale.yes") : t("stale.no");
    return String(value ?? "");
  };
}

export function StalePanel({ chain, diff, loading, sending, ownerName, onReapply, onDiscard, onSaveAsIs }: StalePanelProps) {
  const t = useTranslations("steps.editor");
  const latest = chain.steps.filter((step) => step.status === "open");
  const changed = new Set([
    ...diff.removed.filter((entry) => entry.byOther).map((entry) => entry.id),
    ...diff.overwritten.filter((entry) => entry.fields.some((field) => field.byOther)).map((entry) => entry.id),
  ]);
  const overwrittenByOther = diff.overwritten.filter((entry) => entry.fields.some((field) => field.byOther)).length;
  const removedByOther = diff.removed.filter((entry) => entry.byOther).length;
  return (
    <div className="st-stale" role="alert">
      <p>
        <b>{t("stale.title")}</b>
      </p>
      <p className="small">{t("stale.body")}</p>
      <h4 className="st-sub">{t("stale.latest")}</h4>
      {loading ? (
        <p className="small muted">{t("stale.loading")}</p>
      ) : latest.length === 0 ? (
        <p className="small muted">{t("stale.latestEmpty")}</p>
      ) : (
        <ol className="st-latest">
          {latest.map((step) => (
            <li key={step.id}>
              {step.isDeadline ? <span className="mt-dl">{t("deadline")} · </span> : null}
              <span>{step.title}</span>
              <span className="muted">
                {" · "}
                {step.dueOn ? formatDate(step.dueOn) : ""}
                {" · "}
                {ownerName(step.ownerPersonId) ?? t("otherOwner")}
              </span>
              {changed.has(step.id) ? <span className="st-tag"> {t("stale.changedTag")}</span> : null}
            </li>
          ))}
        </ol>
      )}
      {!loading && diff.destructive ? (
        <p className="small">{t("stale.impact", { removed: removedByOther, overwritten: overwrittenByOther })}</p>
      ) : null}
      <div className="st-staleactions">
        <Button variant="primary" size="sm" disabled={loading || sending} onClick={onReapply}>
          {t("stale.reapply")}
        </Button>
        <Button size="sm" disabled={loading || sending} onClick={onSaveAsIs}>
          {t("stale.useMine")}
        </Button>
        <Button size="sm" disabled={loading} onClick={onDiscard}>
          {t("stale.useTheirs")}
        </Button>
      </div>
      <h4 className="st-sub">{t("stale.mine")}</h4>
    </div>
  );
}

export interface StaleConfirmProps {
  diff: StaleDiff;
  ownerName: (personId: string) => string | undefined;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Names each removal and each overwrite of somebody else's change; nothing is sent before the deliberate click. */
export function StaleConfirm({ diff, ownerName, onConfirm, onCancel }: StaleConfirmProps) {
  const t = useTranslations("steps.editor");
  const format = useFormat(ownerName);
  const label = (field: FieldChange["field"]) =>
    t(`stale.${field === "title" ? "fieldTitle" : field === "owner" ? "fieldOwner" : field === "date" ? "fieldDate" : "fieldDeadline"}`);
  const removed = diff.removed.filter((entry) => entry.byOther);
  const overwritten = diff.overwritten
    .map((entry) => ({ ...entry, fields: entry.fields.filter((field) => field.byOther) }))
    .filter((entry) => entry.fields.length > 0);
  return (
    <Dialog
      open
      onClose={onCancel}
      title={t("stale.confirm.title")}
      footer={
        <>
          <Button onClick={onCancel}>{t("stale.confirm.cancel")}</Button>
          <Button variant="primary" onClick={onConfirm}>
            {t("stale.confirm.action")}
          </Button>
        </>
      }
    >
      <p>{t("stale.confirm.body")}</p>
      {removed.length > 0 ? (
        <>
          <h4 className="st-sub">{t("stale.removed")}</h4>
          <ul className="st-latest">
            {removed.map((entry) => (
              <li key={entry.id}>
                {entry.isDeadline ? <span className="mt-dl">{t("deadline")} · </span> : null}
                <span>{entry.title}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {overwritten.length > 0 ? (
        <>
          <h4 className="st-sub">{t("stale.overwritten")}</h4>
          <ul className="st-latest">
            {overwritten.map((entry) => (
              <li key={entry.id}>
                <span>{entry.title}</span>
                <ul>
                  {entry.fields.map((field) => (
                    <li key={field.field}>
                      {t("stale.change", { field: label(field.field), live: format(field, field.live), mine: format(field, field.mine) })}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {diff.order ? (
        <>
          <h4 className="st-sub">{t("stale.orderChange")}</h4>
          <p className="small">{t("stale.orderNow", { titles: diff.order.live.join(t("stale.orderArrow")) })}</p>
          <p className="small">{t("stale.orderThen", { titles: diff.order.mine.join(t("stale.orderArrow")) })}</p>
        </>
      ) : null}
      {diff.nowDone.length > 0 ? (
        <>
          <h4 className="st-sub">{t("stale.nowDone")}</h4>
          <ul className="st-latest">
            {diff.nowDone.map((entry) => (
              <li key={entry.id}>
                <span>{entry.title}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {diff.gone.length > 0 ? (
        <>
          <h4 className="st-sub">{t("stale.gone")}</h4>
          <ul className="st-latest">
            {diff.gone.map((entry) => (
              <li key={entry.id}>
                <span>{entry.title}</span>
                {entry.edited ? <span className="muted"> · {t("stale.goneEdited")}</span> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Dialog>
  );
}

export interface MergedReportProps {
  conflicts: { id: string; title: string; fields: { field: FieldChange["field"]; live: FieldValue }[] }[];
  retained: { id: string; title: string }[];
  nowDone: { id: string; title: string }[];
  gone: { id: string; title: string; edited: boolean }[];
  orderNotApplied: boolean;
  ownerName: (personId: string) => string | undefined;
  onDismiss: () => void;
}

/** What the merge did, shown until dismissed: the user's edit that was not applied, the steps kept, the steps now done. */
export function MergedReport({ conflicts, retained, nowDone, gone, orderNotApplied, ownerName, onDismiss }: MergedReportProps) {
  const t = useTranslations("steps.editor");
  const format = useFormat(ownerName);
  const label = (field: FieldChange["field"]) =>
    t(`stale.${field === "title" ? "fieldTitle" : field === "owner" ? "fieldOwner" : field === "date" ? "fieldDate" : "fieldDeadline"}`);
  return (
    <div className="st-merged" role="status">
      <p>{t("stale.merged.title")}</p>
      <ul>
        {conflicts.flatMap((entry) =>
          entry.fields.map((field) => (
            <li key={`${entry.id}-${field.field}`}>
              {t("stale.merged.conflict", { field: label(field.field), title: entry.title, live: format(field, field.live) })}
            </li>
          )),
        )}
        {orderNotApplied ? <li>{t("stale.merged.orderKept")}</li> : null}
        {gone.map((entry) => (
          <li key={`g-${entry.id}`} className={entry.edited ? undefined : "muted"}>
            {t(entry.edited ? "stale.merged.gone" : "stale.merged.goneUntouched", { title: entry.title })}
          </li>
        ))}
        {retained.map((entry) => (
          <li key={`r-${entry.id}`}>{t("stale.merged.retained", { title: entry.title })}</li>
        ))}
        {nowDone.map((entry) => (
          <li key={`d-${entry.id}`}>{t("stale.merged.nowDone", { title: entry.title })}</li>
        ))}
      </ul>
      <Button variant="link" size="sm" onClick={onDismiss}>
        {t("stale.merged.dismiss")}
      </Button>
    </div>
  );
}
