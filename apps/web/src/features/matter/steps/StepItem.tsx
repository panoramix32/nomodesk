"use client";
import type { Step } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import type { MouseEvent, ReactNode } from "react";
import { useAnnounce, useToast } from "@/components/shell/Toast";
import { Button, cx } from "@/components/ui";
import { describeDue } from "@/features/today/due";
import { problemKey } from "@/lib/problems";
import { useStepCompletion } from "./mutations";

/** Answers after which sending the same request again cannot succeed: only "close" is offered. */
const FINAL_REASONS = ["matter_archived", "action_done"] as const;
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
  /** True when the people request failed: only then is a missing owner shown as unavailable. */
  ownersUnavailable: boolean;
  /** The business date from the API; undefined while unknown (plain dates are shown then). */
  today: string | undefined;
  /** An archived matter takes no changes: no completion control. */
  readOnly: boolean;
  /** The first open step of its chain. */
  current: boolean;
  /** `position` for chain steps (the number in the circle), `bullet` for standalone steps. */
  marker: "position" | "bullet";
  /** Chain length of SPEC 4.11 for the accessible text "step N of M" of a chain step; unused for standalone steps. */
  chainLength?: number;
}

export interface StepMarkerProps {
  done: boolean;
  /** Number shown in the circle; null for a standalone step (a bullet, no wording). */
  position: number | null;
  chainLength: number;
}

/**
 * The marker of a step: the number in the circle stays the visible text (a check mark when done); a chain step reads
 * "step N of M" to assistive technology, a standalone step reads nothing.
 */
export function StepMarker({ done, position, chainLength }: StepMarkerProps) {
  const t = useTranslations("steps");
  if (position === null) {
    return (
      <span className="mt-n" aria-hidden="true">
        {"•"}
      </span>
    );
  }
  return (
    <span className="mt-n">
      <span aria-hidden="true">{done ? "✓" : position}</span>
      <span className="sr-only">{t("marker", { position, total: chainLength })}</span>
    </span>
  );
}

/** Where focus goes when a step is completed: the next "complete" button, else the previous one. */
function neighbourComplete(current: HTMLElement): HTMLElement | null {
  const buttons = Array.from(document.querySelectorAll<HTMLElement>("main [data-step-action='complete']"));
  const index = buttons.indexOf(current);
  return buttons[index + 1] ?? buttons[index - 1] ?? null;
}

/** One step of the matter page: marker, title, due date and owner, the "how" note and the controls of an open step. */
export function StepItem({ step, matterId, owner, ownersUnavailable, today, readOnly, current, marker, chainLength }: StepItemProps) {
  const t = useTranslations("steps");
  const toast = useToast();
  const announce = useAnnounce();
  const { complete, reopen } = useStepCompletion(matterId);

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
        return step.anchorLabel ? t("due.fillAnchor", { label: step.anchorLabel }) : t("due.noDate");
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

  const reasonOf = (error: unknown): string => {
    const reason = finalReason(error);
    return reason ? t(`failure.reason.${reason}`) : t("failure.tryAgain");
  };

  const ownerText = owner ? owner.fullName : ownersUnavailable ? t("owner.unknown") : null;

  return (
    <li
      className={cx("mt-step", done && "mt-done", emphasised && "mt-cur")}
      aria-current={current && !done && marker === "position" ? "step" : undefined}
    >
      <StepMarker
        done={done}
        position={marker === "position" ? (step.position ?? 0) : null}
        chainLength={chainLength ?? step.position ?? 0}
      />
      <div className="mt-stepbody">
        <div className="mt-t">
          {step.isDeadline && !done ? <span className="mt-dl">{t("deadline")} · </span> : null}
          {step.title}
        </div>
        <div className="mt-m">
          {done ? t("completedLine") : dueText()}
          {ownerText ? (
            <>
              {" · "}
              <span className="mt-wrap">{ownerText}</span>
            </>
          ) : null}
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
          </div>
        ) : null}
      </div>
    </li>
  );
}
