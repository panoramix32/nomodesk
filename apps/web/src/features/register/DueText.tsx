"use client";
import { formatDate, formatDateShort } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { dueKind } from "./due";
import styles from "./register.module.css";

export interface DueTextProps {
  dueOn: string | null;
  /** The business date of the answer the date comes from (never the browser clock). */
  today: string;
  /** Write the overdue date with its year (the client card's sentence); lists use the short form. */
  fullDate?: boolean;
  /** Write the overdue date in a `time` element of its own (the folder card of the client card), the rest as plain text. */
  dateElement?: boolean;
}

/** Overdue (oxblood, with the date), today, tomorrow, or the date itself. A step without a date is a dash. */
export function DueText({ dueOn, today, fullDate = false, dateElement = false }: DueTextProps) {
  const t = useTranslations("register.due");
  if (!dueOn) return <span>—</span>;
  const kind = dueKind(dueOn, today);
  if (kind === "late" && dateElement) {
    return (
      <span className={styles.late}>
        {t.rich("lateTimed", {
          date: formatDate(dueOn),
          time: (chunks) => <time dateTime={dueOn}>{chunks}</time>,
        })}
      </span>
    );
  }
  if (kind === "late") {
    return <span className={styles.late}>{t("late", { date: fullDate ? formatDate(dueOn) : formatDateShort(dueOn) })}</span>;
  }
  if (kind === "today") return <b>{t("today")}</b>;
  if (kind === "tomorrow") return <span>{t("tomorrow")}</span>;
  return <span>{formatDate(dueOn)}</span>;
}
