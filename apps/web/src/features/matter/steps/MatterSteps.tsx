"use client";
import type { Chain, MatterPageResponse, Step } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { Button, Notice } from "@/components/ui";
import { useBusinessDate, useOwnerLookup } from "../queries";
import { StepItem } from "./StepItem";

export interface MatterStepsProps {
  page: MatterPageResponse;
}

/** Index of the first open step of a chain (its current step), or -1 when every step is done. */
export function currentStepIndex(chain: Pick<Chain, "steps">): number {
  return chain.steps.findIndex((step) => step.status === "open");
}

/** Standalone steps: the open ones first, then the done ones, each group in the order the API gave them. */
export function orderStandalone(steps: readonly Step[]): Step[] {
  return [...steps.filter((s) => s.status === "open"), ...steps.filter((s) => s.status === "done")];
}

/**
 * The right column of next steps: each chain with its progress and current step, then the standalone steps. An
 * archived matter shows them read-only. Due wording is computed against the business date of the API only.
 */
export function MatterSteps({ page }: MatterStepsProps) {
  const t = useTranslations("steps");
  const business = useBusinessDate();
  const owners = useOwnerLookup(page);
  const readOnly = page.matter.status === "archived";
  const standalone = orderStandalone(page.standaloneSteps);
  const empty = page.chains.length === 0 && standalone.length === 0;

  return (
    <section className="mt-margin mt-steps" aria-labelledby="mt-steps-title">
      <div className="mt-stepsbox">
        <h2 id="mt-steps-title">{t("title")}</h2>
        {business.failed ? (
          <Notice small role="status">
            <span>{t("businessDate.missing")}</span>{" "}
            <Button variant="link" size="sm" disabled={business.retrying} onClick={business.retry}>
              {t("businessDate.retry")}
            </Button>
          </Notice>
        ) : null}
        {page.chains.map((chain) => {
          const done = chain.steps.filter((s) => s.status === "done").length;
          const current = currentStepIndex(chain);
          const headingId = `mt-chain-${chain.id}`;
          return (
            <section key={chain.id} aria-labelledby={headingId} className="mt-chain">
              <h3 id={headingId}>{chain.name}</h3>
              <div className="small muted mt-progress">{t("progress", { done, total: chain.steps.length })}</div>
              <ol className="mt-steplist">
                {chain.steps.map((step, index) => (
                  <StepItem
                    key={step.id}
                    step={step}
                    matterId={page.matter.id}
                    owner={owners.find(step.ownerPersonId)}
                    today={business.date}
                    readOnly={readOnly}
                    current={index === current}
                    marker="position"
                  />
                ))}
              </ol>
            </section>
          );
        })}
        {standalone.length > 0 ? (
          <section aria-labelledby="mt-standalone-title" className="mt-chain">
            <h3 id="mt-standalone-title">{t("standalone")}</h3>
            <ol className="mt-steplist">
              {standalone.map((step) => (
                <StepItem
                  key={step.id}
                  step={step}
                  matterId={page.matter.id}
                  owner={owners.find(step.ownerPersonId)}
                  today={business.date}
                  readOnly={readOnly}
                  current={false}
                  marker="bullet"
                />
              ))}
            </ol>
          </section>
        ) : null}
        {empty ? <p className="muted mt-noteps">{t("empty")}</p> : null}
      </div>
    </section>
  );
}
