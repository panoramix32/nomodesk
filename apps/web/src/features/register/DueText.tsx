"use client";
import { formatDate, formatDateShort } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { dueKind } from "./due";
import styles from "./register.module.css";

export interface DueTextProps {
  dueOn: string | null;
  /** The business date (from the API) the due date is compared with. Unknown: the plain date is written, with no overdue, today or tomorrow claim. */
  today: string | undefined;
  /** Write the overdue date with its year (the client card's sentence); lists use the short form. */
  fullDate?: boolean;
}

/** Overdue (oxblood, with the date), today, tomorrow, or the date itself. A step without a date is a dash. */
export function DueText({ dueOn, today, fullDate = false }: DueTextProps) {
  const t = useTranslations("register.due");
  if (!dueOn) return <span>—</span>;
  if (today === undefined) return <span>{formatDate(dueOn)}</span>;
  const kind = dueKind(dueOn, today);
  if (kind === "late") {
    return <span className={styles.late}>{t("late", { date: fullDate ? formatDate(dueOn) : formatDateShort(dueOn) })}</span>;
  }
  if (kind === "today") return <b>{t("today")}</b>;
  if (kind === "tomorrow") return <span>{t("tomorrow")}</span>;
  return <span>{formatDate(dueOn)}</span>;
}
