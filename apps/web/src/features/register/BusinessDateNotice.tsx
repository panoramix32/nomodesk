"use client";
import { useTranslations } from "next-intl";
import { Button, Notice } from "@/components/ui";
import { useOfficeToday } from "./queries";

/**
 * Shown only when the business date could not be read: lists then write plain dates, and this notice says why nothing is
 * marked overdue, with a retry. It does not block the screen.
 */
export function BusinessDateNotice() {
  const t = useTranslations("register.dateUnavailable");
  const common = useTranslations("common");
  const today = useOfficeToday();
  if (!today.isError) return null;
  return (
    <Notice small role="status">
      <span>{t("text")}</span>{" "}
      <Button variant="link" onClick={() => void today.refetch()} disabled={today.isFetching}>
        {common("retry")}
      </Button>
    </Notice>
  );
}
