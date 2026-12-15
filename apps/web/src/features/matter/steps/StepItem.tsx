"use client";
import type { Step } from "@nomodesk/shared";
import { formatMinutes } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useRef, type MouseEvent, type ReactNode } from "react";
import { useAnnounce, useToast } from "@/components/shell/Toast";
import { Button, cx } from "@/components/ui";
import { describeDue } from "@/features/today/due";
import { useQuickFailures } from "@/features/today/failures";
import { useQuickTime } from "@/features/today/mutations";
import { problemKey } from "@/lib/problems";
import { useStepCompletion } from "./mutations";

/** Answers after which sending the same request again cannot succeed: only "close" is offered. */
const FINAL_REASONS = ["matter_archived", "action_done", "time_day_limit"] as const;
type FinalReason = (typeof FINAL_REASONS)[number];

function finalReason(error: unknown): FinalReason | null {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code !== "string") return null;
  const key = problemKey(code);
  return (FINAL_REASONS as readonly string[]).includes(key) ? (key as FinalReason) : null;
}

export interface StepOwner {
  fullName: string;
}

export interface StepItemProps {
  step: Step;
  matterId: string;
  /** Who owns the step; undefined when the name could not be resolved. */
  owner: StepOwner | undefined;
  /** The business date from the API; undefined while unknown (plain dates are shown then). */
  today: string | undefined;
  /** An archived matter takes no changes: no complete and no quick-time controls. */
  readOnly: boolean;
  /** The first open step of its chain. */
  current: boolean;
  /** `position` for chain steps (the number in the circle), `bullet` for standalone steps. */
  marker: "position" | "bullet";
}

/** Where focus goes when a step is completed: the next "complete" button, else the previous one. */
function neighbourComplete(current: HTMLElement): HTMLElement | null {
  const buttons = Array.from(document.querySelectorAll<HTMLElement>("main [data-step-action='complete']"));
  const index = buttons.indexOf(current);
  return buttons[index + 1] ?? buttons[index - 1] ?? null;
}

/** One step of the matter page: marker, title, due date and owner, the "how" note and the controls of an open step. */
export function StepItem({ step, matterId, owner, today, readOnly, current, marker }: StepItemProps) {
  const t = useTranslations("steps");
  const toast = useToast();
  const announce = useAnnounce();
  const { complete, reopen } = useStepCompletion(matterId);
  const quick = useQuickTime();
  const { groups: quickFailures, dismiss: dismissQuick } = useQuickFailures(step.id);
  const rowRef = useRef<HTMLLIElement>(null);

  const done = step.status === "done";
  const due = describeDue(step.dueOn, today);
  const emphasised = !done && (marker === "position" ? current : due.kind === "overdue");

  const dueText = (): ReactNode => {
    switch (due.kind) {
      case "overdue":
        return <span className="mt-od">{t("due.overdueSince", { date: due.date })}</span>;
      case "today":
        return <b>{t("due.today")}</b>;
      case "tomorrow":
        return t("due.tomorrow");
      case "date":
        return due.date;
      default:
        return t("due.noDate");
    }
  };

  const reopenStep = () => {
    reopen.mutate(
      { actionId: step.id },
      {
        onSuccess: () => {
          const message = t("toast.reopened");
          toast.show(message);
          announce(message);
        },
      },
    );
  };

  const markComplete = (event: MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    const next = neighbourComplete(button);
    complete.mutate(
      { actionId: step.id },
      {
        onSuccess: () => {
          if (document.activeElement === button || document.activeElement === document.body) next?.focus();
          const message = t("toast.completed", { title: step.title });
          toast.show(message, { label: t("toast.undo"), onAction: () => reopenStep() });
          announce(message);
        },
      },
    );
  };

  const log = (minutes: 15 | 30) => (event: MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    quick.mutate(
      { actionId: step.id, minutes },
      {
        // The button keeps focus so the next quarter hour is one more key press.
        onSettled: () => {
          if (button.isConnected) button.focus();
        },
      },
    );
  };

  const retryQuick = (button: HTMLButtonElement, minutes: 15 | 30, entryId: string | undefined) => {
    if (!entryId) return;
    quick.mutate(
      { actionId: step.id, minutes, retryOf: entryId },
      {
        onSettled: () => {
          if (document.activeElement !== document.body && button.isConnected) return;
          const target = button.isConnected
            ? button
            : rowRef.current?.querySelector<HTMLElement>(`[data-step-action='quick-${minutes}']`);
          target?.focus();
        },
      },
    );
  };

  const reasonOf = (error: unknown): string => {
    const reason = finalReason(error);
    return reason ? t(`failure.reason.${reason}`) : t("failure.tryAgain");
  };

  const ownerText = owner ? owner.fullName : t("owner.unknown");

  return (
    <li
      ref={rowRef}
      className={cx("mt-step", done && "mt-done", emphasised && "mt-cur")}
      aria-current={current && !done && marker === "position" ? "step" : undefined}
    >
      <span className="mt-n" aria-hidden="true">
        {done ? "✓" : marker === "position" ? step.position : "•"}
      </span>
      <div className="mt-stepbody">
        <div className="mt-t">
          {step.isDeadline && !done ? <span className="mt-dl">{t("deadline")} · </span> : null}
          {step.title}
        </div>
        <div className="mt-m">
          {done ? t("completedLine") : dueText()}
          {" · "}
          <span className={cx(!owner && "mt-wrap")}>{ownerText}</span>
        </div>
        {!done && step.howNote ? <div className="mt-how">{t("how", { note: step.howNote })}</div> : null}

        {complete.isError ? (
          <div role="alert" className="mt-fail">
            <span>
              {t("failure.complete")} {reasonOf(complete.error)}
            </span>
            {finalReason(complete.error) ? null : (
              <Button
                variant="link"
                size="sm"
                aria-label={t("failure.completeRetryLabel")}
                disabled={complete.isPending}
                onClick={() => complete.mutate({ actionId: step.id })}
              >
                {t("failure.retry")}
              </Button>
            )}
            <Button variant="link" size="sm" onClick={() => complete.reset()}>
              {t("failure.dismiss")}
            </Button>
          </div>
        ) : null}
        {reopen.isError ? (
          <div role="alert" className="mt-fail">
            <span>
              {t("failure.reopen")} {reasonOf(reopen.error)}
            </span>
            {finalReason(reopen.error) ? null : (
              <Button
                variant="link"
                size="sm"
                aria-label={t("failure.reopenRetryLabel")}
                disabled={reopen.isPending}
                onClick={() => reopen.mutate({ actionId: step.id })}
              >
                {t("failure.retry")}
              </Button>
            )}
            <Button variant="link" size="sm" onClick={() => reopen.reset()}>
              {t("failure.dismiss")}
            </Button>
          </div>
        ) : null}
        {quickFailures.map((failure) => (
          <div key={failure.minutes} role="alert" className="mt-fail">
            <span>
              {t("failure.quick", { minutes: formatMinutes(failure.totalMinutes) })} {reasonOf(quick.error)}
            </span>
            {finalReason(quick.error) ? null : (
              <Button
                variant="link"
                size="sm"
                disabled={failure.retryEntry === null}
                aria-label={t("failure.quickRetryLabel", { minutes: formatMinutes(failure.minutes) })}
                onClick={(event) => retryQuick(event.currentTarget, failure.minutes, failure.retryEntry?.id)}
              >
                {t("failure.retry")}
              </Button>
            )}
            <Button variant="link" size="sm" onClick={() => dismissQuick(failure.minutes)}>
              {t("failure.dismiss")}
            </Button>
          </div>
        ))}

        {!done && !readOnly ? (
          <div className="mt-actions">
            <Button
              variant="link"
              size="sm"
              data-step-action="complete"
              aria-label={t("completeLabel", { title: step.title })}
              disabled={complete.isPending}
              onClick={markComplete}
            >
              {t("complete")}
            </Button>
            {([15, 30] as const).map((minutes) => (
              <Button
                key={minutes}
                variant="compact"
                data-step-action={`quick-${minutes}`}
                aria-label={t("quickLabel", { minutes, title: step.title })}
                onClick={log(minutes)}
              >
                {t("quickShort", { minutes })}
              </Button>
            ))}
          </div>
        ) : null}
      </div>
    </li>
  );
}
