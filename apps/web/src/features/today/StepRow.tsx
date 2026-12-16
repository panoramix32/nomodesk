"use client";
import type { TodayAction } from "@nomodesk/shared";
import { formatMinutes } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRef, type MouseEvent, type ReactNode } from "react";
import { Button, Checkbox, WhoBadge } from "@/components/ui";
import { describeDue } from "./due";
import { useQuickFailures, type QuickFailureGroup } from "./failures";
import { useCompleteStep, useQuickTime } from "./mutations";

export interface StepRowProps {
  action: TodayAction;
  showOwner: boolean;
  showMatter: boolean;
  /** More buttons after +15′ and +30′ (the composer's pen button arrives with its own card). */
  extraActions?: ReactNode;
  /** The business date of the answer the row comes from; it decides overdue, today and tomorrow. */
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
  // Problem codes are data, not literals, so this translator is looked up by a runtime key.
  const reasons = useTranslations("errors.codes") as unknown as ((key: string) => string) & { has(key: string): boolean };
  const quick = useQuickTime();
  const complete = useCompleteStep();
  const { groups: failures, dismiss } = useQuickFailures(action.id);
  const rowRef = useRef<HTMLDivElement>(null);
  const due = describeDue(action.dueOn, today);

  const log = (minutes: 15 | 30) => (event: MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    quick.mutate(
      { actionId: action.id, minutes },
      {
        // The button keeps focus: a keyboard user can press it again for the next quarter hour.
        onSettled: () => {
          if (button.isConnected) button.focus();
        },
      },
    );
  };

  const retry = (button: HTMLButtonElement, minutes: 15 | 30, entryId: string | undefined) => {
    if (!entryId) return;
    quick.mutate(
      { actionId: action.id, minutes, retryOf: entryId },
      {
        // A pending retry is disabled (focus drops to the page); afterwards focus returns to the retry control, or to the
        // matching quick button when a successful retry removed the alert.
        onSettled: () => {
          if (document.activeElement !== document.body && button.isConnected) return;
          const target = button.isConnected ? button : rowRef.current?.querySelector<HTMLElement>(`[data-testid="quick-${minutes}"]`);
          target?.focus();
        },
      },
    );
  };

  // A lost answer says the outcome is unknown and that the retry of this very press is safe (same key, counted once), until
  // the server no longer keeps the key: then it says to check the step's total first and offers no retry. A refusal says nothing was recorded, with the problem's own text where the catalogue has one.
  const failureText = (failure: QuickFailureGroup): string => {
    const minutes = formatMinutes(failure.totalMinutes);
    if (failure.kind === "lost") return t(failure.expired ? "outcomeUnknownExpired" : "outcomeUnknown", { minutes });
    return failure.reasonKey && reasons.has(failure.reasonKey)
      ? t("notRecordedWhy", { minutes, reason: reasons(failure.reasonKey) })
      : t("notRecorded", { minutes });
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
    <div className="td-row" ref={rowRef}>
      <Checkbox
        aria-label={t("complete", { title: action.title })}
        checked={false}
        disabled={complete.isPending}
        onChange={(event) => {
          const box = event.currentTarget;
          // The neighbour is picked now, while the row is still there; focus moves once the server accepted the step.
          const next = neighbourCheckbox(box);
          complete.mutate({
            actionId: action.id,
            onCompleted: () => {
              if (document.activeElement === box || document.activeElement === document.body) next?.focus();
            },
          });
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
          {action.position !== null && action.chainLength !== null ? (
            <>{t("chainStep", { position: action.position, length: action.chainLength })} · </>
          ) : null}
          {dueText()}
          {action.loggedTodayMinutes > 0 ? (
            <>
              {" · "}
              <span className="td-ok">{t("logged", { minutes: formatMinutes(action.loggedTodayMinutes) })}</span>
            </>
          ) : null}
        </div>
        {failures.map((failure) => (
          <div key={`${failure.minutes}:${failure.kind}:${failure.reasonKey ?? ""}:${failure.expired}`} role="alert" className="td-fail">
            <span>{failureText(failure)}</span>
            {failure.expired ? null : (
              <Button
                variant="link"
                size="sm"
                disabled={failure.retryEntry === null}
                aria-label={t("retryLabel", { minutes: formatMinutes(failure.minutes) })}
                onClick={(event) => retry(event.currentTarget, failure.minutes, failure.retryEntry?.id)}
              >
                {t("retry")}
              </Button>
            )}
            <Button variant="link" size="sm" onClick={() => dismiss(failure)}>
              {t("dismissFailure")}
            </Button>
          </div>
        ))}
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
