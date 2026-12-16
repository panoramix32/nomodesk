"use client";
// One template as a card: name and category, the review mark, then the steps with timing, owner, deadline mark and "how" note.
// Everybody reads the card; administrators also edit, mark it reviewed and archive it. A template that no lawyer of the office
// has reviewed says so on the card (SPEC 4.4), in the words of the specification.
import { formatDate, type Template } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button } from "@/components/ui";
import { Failure } from "./Failure";
import { useReviewTemplate } from "./mutations";

export interface TemplateCardProps {
  template: Template;
  categoryName: string | null;
  /** The full name of a person, or undefined when the people list does not hold them. */
  personName: (personId: string) => string | undefined;
  /** The people list could not be read: an owner that is not found is then "unavailable", not "unknown". */
  peopleFailed: boolean;
  canEdit: boolean;
  /** This template is open in the editor: its own actions wait. */
  editing: boolean;
  /** Some editor is open: a second one is not started over it. */
  editorOpen: boolean;
  onEdit: () => void;
  onArchive: () => void;
}

export function TemplateCard({
  template,
  categoryName,
  personName,
  peopleFailed,
  canEdit,
  editing,
  editorOpen,
  onEdit,
  onArchive,
}: TemplateCardProps) {
  const t = useTranslations("settingsTemplates.card");
  const toast = useToast();
  const review = useReviewTemplate(template.id);
  const [failed, setFailed] = useState<unknown>(null);

  const reviewer = template.reviewedBy ? personName(template.reviewedBy) : undefined;

  function markReviewed() {
    if (review.isPending) return;
    setFailed(null);
    review.mutate(undefined, {
      onSuccess: () => toast.show(t("reviewedToast", { name: template.name })),
      onError: (error) => setFailed(error),
    });
  }

  const steps = [...template.steps].sort((a, b) => a.position - b.position);

  return (
    <article className="tp-card" data-template-id={template.id} aria-labelledby={`tp-${template.id}`}>
      <h2 id={`tp-${template.id}`} className="tp-card-title">
        {template.name}
        {categoryName ? <span className="tp-cat">{categoryName}</span> : null}
      </h2>
      {/* The sentence about an unreviewed template stands once at the top of the page; a card carries a small mark only. */}
      <p className={template.reviewedAt ? "small muted tp-review" : "small muted tp-review tp-unreviewed"}>
        {template.reviewedAt
          ? reviewer
            ? t("reviewedBy", { name: reviewer, date: formatDate(template.reviewedAt) })
            : t("reviewed", { date: formatDate(template.reviewedAt) })
          : t("unreviewedMark")}
      </p>
      {template.anchors.length > 0 ? (
        <p className="small muted tp-anchors">
          {t("anchors", { labels: [...template.anchors].sort((a, b) => a.sortOrder - b.sortOrder).map((a) => `«${a.label}»`).join(", ") })}
        </p>
      ) : null}
      {steps.length === 0 ? <p className="small muted">{t("noSteps")}</p> : null}
      <ol className="tp-card-steps">
        {steps.map((step, index) => {
          const owner =
            step.ownerMode === "lead"
              ? t("ownerLead")
              : ((step.ownerPersonId ? personName(step.ownerPersonId) : undefined) ?? (peopleFailed ? t("ownerUnavailable") : t("ownerUnknown")));
          const timing = t(`timing.${step.offsetUnit}`, { value: step.offsetValue });
          return (
            <li key={step.id} className="tp-card-step">
              <span className="tp-n" aria-hidden="true">
                {index + 1}
              </span>
              <div className="tp-step-body">
                <div className="tp-step-title">
                  {step.isDeadline ? <span className="tp-dl">{t("deadline")}</span> : null}
                  {step.title}
                </div>
                <div className="tp-step-meta">
                  {step.anchorLabel ? t("timingFrom", { timing, label: step.anchorLabel }) : timing}
                  {" · "}
                  {owner}
                </div>
                {step.howNote ? <div className="tp-how">{t("how", { note: step.howNote })}</div> : null}
              </div>
            </li>
          );
        })}
      </ol>
      {failed ? (
        <Failure what="review" error={failed} retrying={review.isPending} onRetry={markReviewed} onDismiss={() => setFailed(null)} />
      ) : null}
      {canEdit ? (
        <div className="tp-card-actions">
          <Button
            variant="link"
            size="sm"
            data-edit-for={template.id}
            aria-label={t("editOf", { name: template.name })}
            aria-expanded={editing}
            disabled={editorOpen}
            onClick={onEdit}
          >
            {t("edit")}
          </Button>
          {template.reviewedAt ? null : (
            <Button
              variant="link"
              size="sm"
              aria-label={t("reviewOf", { name: template.name })}
              aria-busy={review.isPending || undefined}
              disabled={editing}
              onClick={markReviewed}
            >
              {t("review")}
            </Button>
          )}
          <Button variant="link" size="sm" aria-label={t("archiveOf", { name: template.name })} disabled={editing} onClick={onArchive}>
            {t("archive")}
          </Button>
        </div>
      ) : null}
    </article>
  );
}
