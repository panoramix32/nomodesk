"use client";
import type { Chain, MatterPageResponse } from "@nomodesk/shared";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button, Notice } from "@/components/ui";
import { useBusinessDate, useOwnerLookup } from "../queries";
import { AddStepForm } from "./AddStepForm";
import { chainLengthOf } from "./draft";
import { StepEditor } from "./StepEditor";
import { StepItem } from "./StepItem";
import "./steps.css";

export interface MatterStepsProps {
  page: MatterPageResponse;
}

/** Index of the first open step of a chain (its current step), or -1 when every step is done. */
export function currentStepIndex(chain: Pick<Chain, "steps">): number {
  return chain.steps.findIndex((step) => step.status === "open");
}

/** The chain a freshly opened matter starts editing: the first one that has an open step. */
function firstEditableChain(page: MatterPageResponse): string | null {
  return page.chains.find((chain) => chain.steps.some((step) => step.status === "open"))?.id ?? null;
}

/**
 * The right column of next steps: each chain with its progress and current step, then the standalone steps. An
 * archived matter shows them read-only. Due wording is computed against the business date of the API only. A chain can be
 * edited (one at a time); a matter that was just opened (`?opened=1`) starts with its chain in edit mode.
 */
export function MatterSteps({ page }: MatterStepsProps) {
  const t = useTranslations("steps");
  const business = useBusinessDate();
  const owners = useOwnerLookup(page);
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const readOnly = page.matter.status === "archived";
  const opened = search.get("opened") === "1";
  const [editing, setEditing] = useState<string | null>(() => (opened && !readOnly ? firstEditableChain(page) : null));
  const focusEditFor = useRef<string | null>(null);
  // The design lists open standalone steps only.
  const standalone = page.standaloneSteps.filter((step) => step.status === "open");
  const empty = page.chains.length === 0 && standalone.length === 0;

  // After the editor closes, focus goes back to the "edit" button of that chain.
  useEffect(() => {
    const chainId = focusEditFor.current;
    if (!chainId || editing !== null) return;
    focusEditFor.current = null;
    document.querySelector<HTMLElement>(`[data-edit-chain='${chainId}']`)?.focus();
  });

  const finished = (chainId: string) => {
    focusEditFor.current = chainId;
    setEditing(null);
    // The notice of a freshly opened matter belongs to the edit mode it started: it goes with it.
    if (opened) router.replace(pathname, { scroll: false });
  };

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
          const length = chainLengthOf(chain.steps);
          const editingThis = editing === chain.id;
          return (
            <section key={chain.id} aria-labelledby={headingId} className="mt-chain">
              <div className="st-chainhead">
                <h3 id={headingId}>{chain.name}</h3>
                {!readOnly && editing === null ? (
                  <Button
                    variant="link"
                    size="sm"
                    data-edit-chain={chain.id}
                    aria-describedby={headingId}
                    onClick={() => setEditing(chain.id)}
                  >
                    {t("editor.open")}
                  </Button>
                ) : null}
              </div>
              {editingThis ? (
                <StepEditor
                  page={page}
                  chain={chain}
                  ownerName={(personId) => owners.find(personId)?.fullName}
                  today={business.date}
                  onFinished={() => finished(chain.id)}
                />
              ) : (
                <>
                  <div className="small muted mt-progress">{t("progress", { done, total: chain.steps.length })}</div>
                  <ol className="mt-steplist">
                    {chain.steps.map((step, index) => (
                      <StepItem
                        key={step.id}
                        step={step}
                        matterId={page.matter.id}
                        owner={owners.find(step.ownerPersonId)}
                        ownersUnavailable={owners.unavailable}
                        today={business.date}
                        readOnly={readOnly}
                        current={index === current}
                        marker="position"
                        chainLength={length}
                      />
                    ))}
                  </ol>
                </>
              )}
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
                  ownersUnavailable={owners.unavailable}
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
        {!readOnly && editing === null ? (
          <AddStepForm page={page} ownerName={(personId) => owners.find(personId)?.fullName} />
        ) : null}
      </div>
    </section>
  );
}
