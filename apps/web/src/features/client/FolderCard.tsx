"use client";
import type { ClientMatterSummary } from "@nomodesk/shared";
import { formatDateShort } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DueText } from "@/features/register/DueText";
import styles from "./client.module.css";

export interface FolderCardProps {
  matter: ClientMatterSummary;
  /** The business date of the client card's own answer. */
  today: string;
}

const NOTE_MAX = 170;

/** An active matter on the client card: code tab, title, a quote of the last note and the next step. */
export function FolderCard({ matter, today }: FolderCardProps) {
  const t = useTranslations("client.folder");
  const { lastEvent, nextStep } = matter;
  const note = lastEvent && lastEvent.note.length > NOTE_MAX ? `${lastEvent.note.slice(0, NOTE_MAX - 2)}…` : lastEvent?.note;
  return (
    <Link className={styles.folder} href={`/matters/${matter.id}`}>
      <div className={styles.tab}>
        <div className={styles.code}>{matter.code}</div>
        <span className={styles.cat}>{matter.categoryName}</span>
        <div className={`small muted ${styles.lead}`}>{t("lead", { name: matter.leadName })}</div>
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
              {nextStep.title} · <DueText dueOn={nextStep.dueOn} today={today} dateElement /> · {nextStep.ownerName}
              {nextStep.chainPosition !== null && nextStep.chainLength !== null ? (
                <>
                  {" "}
                  <span className="small muted">
                    {t("chainStep", { position: nextStep.chainPosition, length: nextStep.chainLength })}
                  </span>
                </>
              ) : null}
            </>
          ) : (
            t("noNext")
          )}
        </div>
      </div>
    </Link>
  );
}
