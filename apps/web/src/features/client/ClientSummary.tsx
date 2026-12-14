"use client";
import { formatDate, type ClientCardResponse } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { DueText } from "@/features/register/DueText";
import styles from "./client.module.css";

export interface ClientSummaryProps {
  card: ClientCardResponse;
  today: string | undefined;
}

/** The status sentence: counts, the latest entry over all matters, and the earliest open dated step. */
export function ClientSummary({ card, today }: ClientSummaryProps) {
  const t = useTranslations("client.summary");
  const kinds = useTranslations("client.kinds");
  const { activeMatters, archivedMatters, lastEvent, nextStep } = card;
  if (activeMatters.length + archivedMatters.length === 0) return <p className={styles.sum}>{t("none")}</p>;
  return (
    <p className={styles.sum}>
      {t("counts", { active: activeMatters.length, archived: archivedMatters.length })}{" "}
      {lastEvent
        ? t("last", {
            date: formatDate(lastEvent.occurredOn),
            kind: kinds(lastEvent.kind),
            author: lastEvent.authorName,
            code: lastEvent.matterCode,
          })
        : null}{" "}
      {nextStep ? (
        <>
          {t("nextLabel")} <b>{nextStep.title}</b>, <DueText dueOn={nextStep.dueOn} today={today} fullDate />{" "}
          {t("owner", { name: nextStep.ownerName })}
        </>
      ) : null}
    </p>
  );
}
