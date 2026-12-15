"use client";
// How a step's due date reads inside the composer and its picker, against the business date the API sent.
import { useTranslations } from "next-intl";
import { describeDue } from "@/features/today/due";

export function useDueLabel(): (dueOn: string | null, today: string | undefined) => string {
  const t = useTranslations("composer.picker");
  return (dueOn, today) => {
    const due = describeDue(dueOn, today);
    switch (due.kind) {
      case "overdue":
        return t("overdueSince", { date: due.date });
      case "today":
        return t("dueToday");
      case "tomorrow":
        return t("dueTomorrow");
      case "date":
        return due.date;
      default:
        return t("noDate");
    }
  };
}
