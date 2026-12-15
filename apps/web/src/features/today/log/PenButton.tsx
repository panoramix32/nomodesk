"use client";
import type { TodayAction } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui";
import { PenIcon } from "@/features/composer/icons";
import { useTodayLog } from "./TodayLog";

/** The pen button of a step row: opens the composer on the step's matter with the step ticked as done. */
export function PenButton({ action }: { action: TodayAction }) {
  const t = useTranslations("composer.pen");
  const log = useTodayLog();
  return (
    <Button
      variant="compact"
      aria-label={t("label", { title: action.title })}
      title={t("title")}
      onClick={(event) => log.writeFor(action, event.currentTarget)}
    >
      <PenIcon />
    </Button>
  );
}
