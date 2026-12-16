"use client";
// One step of the template in the editor: title, offset and unit, the named date it counts from, owner, deadline mark, the
// "how" note and the buttons that move or remove it. The fields sit in a fieldset named by the step's position, so the
// labels stay short and every control still has a name that says which step it belongs to.
import { OFFSET_UNITS, FIELD_LIMITS } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button, Checkbox, Field, Select, TextInput } from "@/components/ui";
import { LEAD_OWNER, OFFSET_MAX, type DraftAnchor, type DraftStep } from "./draft";
import { FieldTextarea } from "./FieldTextarea";

export interface OwnerOption {
  id: string;
  name: string;
}

export interface StepFieldsProps {
  step: DraftStep;
  /** Position in the list, from 1. */
  position: number;
  total: number;
  anchors: readonly DraftAnchor[];
  owners: readonly OwnerOption[];
  /** The message for a field of this step (`title`, `howNote`, `offsetValue`, `anchorLabel`, `ownerPersonId`), if any. */
  errorOf: (field: string) => string | undefined;
  onChange: (change: Partial<Omit<DraftStep, "key">>) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}

export function StepFields({
  step,
  position,
  total,
  anchors,
  owners,
  errorOf,
  onChange,
  onMove,
  onRemove,
}: StepFieldsProps) {
  const t = useTranslations("settingsTemplates.step");
  // The "how" note starts folded unless the step already has one; typing never folds it again.
  const [howOpen] = useState(step.howNote.trim() !== "");
  const listed = step.owner === LEAD_OWNER || owners.some((owner) => owner.id === step.owner);
  const ownerErrorText = errorOf("ownerPersonId");
  const titleError = errorOf("title");
  const offsetError = errorOf("offsetValue");
  const anchorError = errorOf("anchorLabel");
  const noteError = errorOf("howNote");

  return (
    <li className="tp-step" data-step-key={step.key}>
      <fieldset className="tp-stepset">
        <legend>{t("legend", { position })}</legend>
        <div className="tp-stepgrid">
          <Field className="tp-f-title" label={t("title")} {...(titleError ? { error: titleError } : {})}>
            <FieldTextarea
              rows={1}
              data-ctl="title"
              maxLength={FIELD_LIMITS.stepTitle}
              value={step.title}
              onKeyDown={(event) => {
                // A title is one line: Enter does nothing here (a newline would be refused at save).
                if (event.key === "Enter") event.preventDefault();
              }}
              onChange={(event) => onChange({ title: event.target.value.replace(/[\r\n]+/g, " ") })}
            />
          </Field>
          <Field className="tp-f-offset" label={t("offset")} {...(offsetError ? { error: offsetError } : {})}>
            <TextInput
              type="number"
              inputMode="numeric"
              min={0}
              max={OFFSET_MAX}
              step={1}
              data-ctl="offset"
              value={step.offset}
              onChange={(event) => onChange({ offset: event.target.value })}
            />
          </Field>
          <Field className="tp-f-unit" label={t("unit")}>
            <Select
              data-ctl="unit"
              value={step.unit}
              onChange={(event) => onChange({ unit: event.target.value === "months" ? "months" : "days" })}
            >
              {OFFSET_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {t(`units.${unit}`)}
                </option>
              ))}
            </Select>
          </Field>
          {anchors.length > 0 ? (
            <Field className="tp-f-anchor" label={t("anchor")} {...(anchorError ? { error: anchorError } : {})}>
              <Select
                data-ctl="anchor"
                value={step.anchorKey ?? ""}
                onChange={(event) => onChange({ anchorKey: event.target.value === "" ? null : event.target.value })}
              >
                <option value="">{t("anchorOpening")}</option>
                {anchors.map((anchor, index) => (
                  <option key={anchor.key} value={anchor.key}>
                    {anchor.label.trim() === "" ? t("anchorUnnamed", { position: index + 1 }) : anchor.label}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field className="tp-f-owner" label={t("owner")} {...(ownerErrorText ? { error: ownerErrorText } : {})}>
            <Select data-ctl="owner" value={step.owner} onChange={(event) => onChange({ owner: event.target.value })}>
              <option value={LEAD_OWNER}>{t("ownerLead")}</option>
              {owners.map((owner) => (
                <option key={owner.id} value={owner.id}>
                  {owner.name}
                </option>
              ))}
              {listed ? null : <option value={step.owner}>{t("ownerUnavailable")}</option>}
            </Select>
          </Field>
        </div>
        <div className="tp-steprow">
          <Checkbox
            label={t("deadline")}
            aria-label={t("deadlineOf", { position })}
            data-ctl="deadline"
            checked={step.isDeadline}
            onChange={(event) => onChange({ isDeadline: event.target.checked })}
          />
          <div className="tp-stepbuttons">
            <Button
              variant="compact"
              data-ctl="up"
              aria-label={t("moveUp", { position })}
              disabled={position === 1}
              onClick={() => onMove(-1)}
            >
              <span aria-hidden="true">{t("arrowUp")}</span>
            </Button>
            <Button
              variant="compact"
              data-ctl="down"
              aria-label={t("moveDown", { position })}
              disabled={position === total}
              onClick={() => onMove(1)}
            >
              <span aria-hidden="true">{t("arrowDown")}</span>
            </Button>
            <Button variant="compact" data-ctl="remove" aria-label={t("removeOf", { position })} onClick={onRemove}>
              {t("remove")}
            </Button>
          </div>
        </div>
        <details className="tp-howbox" open={howOpen}>
          <summary>{t("howSummary")}</summary>
          <Field label={t("how")} hint={t("howHint")} optional {...(noteError ? { error: noteError } : {})}>
            <FieldTextarea
              rows={1}
              data-ctl="how"
              maxLength={FIELD_LIMITS.stepHowNote}
              value={step.howNote}
              onChange={(event) => onChange({ howNote: event.target.value })}
            />
          </Field>
        </details>
      </fieldset>
    </li>
  );
}
