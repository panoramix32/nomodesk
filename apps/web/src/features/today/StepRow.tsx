"use client";
import type { TodayAction } from "@nomodesk/shared";
import { formatMinutes } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { MouseEvent, ReactNode } from "react";
import { Button, Checkbox, WhoBadge } from "@/components/ui";
import { describeDue } from "./due";
import { useCompleteStep, useQuickTime } from "./mutations";

export interface StepRowProps {
  action: TodayAction;
  showOwner: boolean;
  showMatter: boolean;
  /** More buttons after +15′ and +30′ (the composer's pen button arrives with its own card). */
  extraActions?: ReactNode;
  /** The business date of the answer the row comes from; it decides "εκπρόθεσμο", "σήμερα" and "αύριο". */
  today?: string;
}

/** Where focus goes when a row disappears: the next step's checkbox, else the previous one. */
function neighbourCheckbox(current: HTMLElement): HTMLElement | null {
  const boxes = Array.from(document.querySelectorAll<HTMLElement>("main input[type='checkbox']"));
  const index = boxes.indexOf(current);
  return boxes[index + 1] ?? boxes[index - 1] ?? null;
}

/**
 * One open step: a checkbox to complete it, the title, where it belongs and when it is due, and the +15′ / +30′
 * buttons that log time on it in one click. A row is a `div`; the caller groups rows.
 */
export function StepRow({ action, showOwner, showMatter, extraActions, today }: StepRowProps) {
  const t = useTranslations("today.row");
  const quick = useQuickTime();
  const complete = useCompleteStep();
  const due = describeDue(action.dueOn, today);

  const log = (minutes: 15 | 30) => (event: MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    quick.mutate(
      { actionId: action.id, minutes },
      {
        // The button keeps focus: a keyboard user can press it again for the next quarter hour.
        onSuccess: () => {
          if (button.isConnected) button.focus();
        },
      },
    );
  };

  const dueText = (): ReactNode => {
    switch (due.kind) {
      case "overdue":
        return <span className="td-od">{t("overdueSince", { date: due.date })}</span>;
      case "today":
        return <b>{t("dueToday")}</b>;
      case "tomorrow":
        return t("dueTomorrow");
      case "date":
        return due.date;
      default:
        return t("noDate");
    }
  };

  const clientLabel = action.clientShortName ?? action.clientName;

  return (
    <div className="td-row">
      <Checkbox
        aria-label={t("complete", { title: action.title })}
        checked={false}
        disabled={complete.isPending}
        onChange={(event) => {
          const box = event.currentTarget;
          complete.mutate(
            { actionId: action.id },
            {
              onSuccess: () => {
                if (document.activeElement === box || document.activeElement === document.body) neighbourCheckbox(box)?.focus();
              },
            },
          );
        }}
      />
      <div className="td-main">
        <div className="td-title">
          {action.isDeadline ? <span className="td-dl">{t("deadline")} · </span> : null}
          {action.title}
        </div>
        <div className="td-meta">
          {showMatter ? (
            <>
              <Link className="num" href={`/matters/${action.matterId}`}>
                {action.matterCode}
              </Link>
              {" · "}
              <Link href={`/clients/${action.clientId}`}>{clientLabel}</Link>
              {" · "}
            </>
          ) : null}
          {action.position !== null ? <>{t("chainStep", { position: action.position })} · </> : null}
          {dueText()}
          {action.loggedTodayMinutes > 0 ? (
            <>
              {" · "}
              <span className="td-ok">{t("logged", { minutes: formatMinutes(action.loggedTodayMinutes) })}</span>
            </>
          ) : null}
        </div>
      </div>
      <div className="td-actions">
        {showOwner ? <WhoBadge initials={action.ownerInitials} name={action.ownerName} /> : null}
        {([15, 30] as const).map((minutes) => (
          <Button
            key={minutes}
            variant="compact"
            data-testid={`quick-${minutes}`}
            aria-label={t("quickLabel", { minutes, title: action.title })}
            onClick={log(minutes)}
          >
            {t("quickShort", { minutes })}
          </Button>
        ))}
        {extraActions}
      </div>
    </div>
  );
}
