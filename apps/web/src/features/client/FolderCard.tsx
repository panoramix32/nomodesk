"use client";
import type { ClientMatterSummary } from "@nomodesk/shared";
import { formatDateShort } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DueText } from "@/features/register/DueText";
import styles from "./client.module.css";

export interface FolderCardProps {
  matter: ClientMatterSummary;
  /** The business date from the API; undefined while it is unknown. */
  today: string | undefined;
  /** Name of the matter's lead, when known. */
  leadName: string | undefined;
}

const NOTE_MAX = 170;

/** An active matter on the client card: code tab, title, a quote of the last note and the next step. */
export function FolderCard({ matter, today, leadName }: FolderCardProps) {
  const t = useTranslations("client.folder");
  const { lastEvent, nextStep } = matter;
  const note = lastEvent && lastEvent.note.length > NOTE_MAX ? `${lastEvent.note.slice(0, NOTE_MAX - 2)}…` : lastEvent?.note;
  return (
    <Link className={styles.folder} href={`/matters/${matter.id}`}>
      <div className={styles.tab}>
        <div className={styles.code}>{matter.code}</div>
        <span className={styles.cat}>{matter.categoryName}</span>
        {leadName ? <div className={`small muted ${styles.lead}`}>{t("lead", { name: leadName })}</div> : null}
      </div>
      <div className={styles.bd}>
        <div className={styles.ttl}>{matter.title}</div>
        {lastEvent ? (
          <div className={styles.q}>
            {formatDateShort(lastEvent.occurredOn)} — {note}
          </div>
        ) : null}
        <div className={styles.nx}>
          <span className={styles.lbl}>{t("next")}</span> ·{" "}
          {nextStep ? (
            <>
              {nextStep.title} · <DueText dueOn={nextStep.dueOn} today={today} /> · {nextStep.ownerName}
            </>
          ) : (
            t("noNext")
          )}
        </div>
      </div>
    </Link>
  );
}
