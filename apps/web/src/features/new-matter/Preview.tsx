"use client";
// The preview of the matter to open: what the matter will look like once it is opened. It is a proposal: the steps are the shared
// `instantiateTemplate` (the function the server runs when it opens the matter) applied to what is on the form and to the
// business date of the API, and the code is the preview of the next code. The server computes both again on opening; the
// matter page shows what it computed. Dates that hang on a named date are shown only once that date is filled, and with no
// business date the dates counted from the opening day are not shown at all (never the browser clock).
import { formatDate, instantiateTemplate, type Category, type NextCodeResponse, type Template } from "@nomodesk/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useId, useMemo, type ReactNode } from "react";
import { Button, Notice, cx } from "@/components/ui";
import type { BusinessDate } from "@/features/matter/queries";

/** Only used to run the shared function while the business date is unknown; the dates it gives are never shown. */
const UNUSED_OPENING_DATE = "2000-01-03";

export interface PreviewProps {
  category: Category | null;
  /** The chosen template; null for "no template". */
  template: Template | null;
  /** What was chosen is no longer offered: say that a new choice is needed instead of showing a preview without steps. */
  choicePending?: boolean;
  clientName: string | null;
  leadName: string;
  leadPersonId: string;
  title: string;
  /** Named dates by label (an unset date is absent or null). */
  anchorDates: Record<string, string | null>;
  nextCode: UseQueryResult<NextCodeResponse>;
  business: BusinessDate;
  ownerName: (personId: string) => string | undefined;
  /** The submit button, rendered at the foot of the preview as in the design. */
  children: ReactNode;
}

export function Preview({
  category,
  template,
  choicePending = false,
  clientName,
  leadName,
  leadPersonId,
  title,
  anchorDates,
  nextCode,
  business,
  ownerName,
  children,
}: PreviewProps) {
  const t = useTranslations("newMatter.preview");
  const headingId = useId();

  const steps = useMemo(() => {
    if (!template) return [];
    return instantiateTemplate(template, { openedOn: business.date ?? UNUSED_OPENING_DATE, leadPersonId, anchorDates }).map(
      (step) => ({
        ...step,
        // A date counted from the opening day needs the business date; one counted from a named date does not.
        shown: step.anchorLabel !== null || business.date !== undefined,
      }),
    );
  }, [template, business.date, leadPersonId, anchorDates]);

  const dateText = (step: (typeof steps)[number]): string => {
    if (step.dueOn && step.shown) return formatDate(step.dueOn);
    if (step.anchorLabel !== null) return t("dateMissingAnchor", { label: step.anchorLabel });
    return t("datePending");
  };

  return (
    <aside className="nm-preview" aria-labelledby={headingId}>
      <h2 className="nm-pvlabel" id={headingId}>
        {t("title")}
      </h2>
      <div className="nm-pvhead">
        {nextCode.data ? (
          <span className="num nm-pvcode">{nextCode.data.code}</span>
        ) : nextCode.isError ? (
          <span className="small nm-pvfail" role="alert">
            {t("codeFailed")}{" "}
            <Button variant="link" size="sm" disabled={nextCode.isFetching} onClick={() => void nextCode.refetch()}>
              {t("codeRetry")}
            </Button>
          </span>
        ) : null}
        {category ? <span className="mt-cat">{t("category", { name: category.name })}</span> : <span className="muted small">{t("noCategory")}</span>}
      </div>
      {nextCode.data ? <div className="small muted">{t("codeNote")}</div> : null}
      <h3 className="nm-pvtitle">{title.trim() ? title : <span className="muted">{t("noTitle")}</span>}</h3>
      <div className="small muted">
        {clientName ?? t("noClient")} · {t("lead", { name: leadName })}
      </div>

      {business.failed ? (
        <div className="mt-fail" role="alert">
          <span>{t("businessDateFailed")}</span>
          <Button variant="link" size="sm" disabled={business.retrying} onClick={business.retry}>
            {t("businessDateRetry")}
          </Button>
        </div>
      ) : null}

      {template ? (
        <>
          <h3 className="nm-pvsteps">{t("steps")}</h3>
          <ol className="mt-steplist" data-testid="preview-steps">
            {steps.map((step, index) => (
              <li key={`${step.position}-${step.title}`} className={cx("mt-step", index === 0 && "mt-cur")}>
                <span className="mt-n" aria-hidden="true">
                  {index + 1}
                </span>
                <div className="mt-stepbody">
                  <div className="mt-t">
                    {step.isDeadline ? <span className="mt-dl">{t("deadline")} · </span> : null}
                    {step.title}
                  </div>
                  <div className="mt-m">
                    {dateText(step)}
                    {" · "}
                    <span className="mt-wrap">{ownerName(step.ownerPersonId) ?? t("ownerUnknown")}</span>
                  </div>
                  {step.howNote ? <div className="mt-how">{t("how", { note: step.howNote })}</div> : null}
                </div>
              </li>
            ))}
          </ol>
          {template.reviewedAt === null ? <Notice small>{t("unreviewed")}</Notice> : null}
          <p className="small muted">{t("dateNote")}</p>
        </>
      ) : (
        <p className="small muted nm-pvnone">{choicePending ? t("choosePending") : category ? t("noSteps") : t("pickCategory")}</p>
      )}
      {children}
    </aside>
  );
}
