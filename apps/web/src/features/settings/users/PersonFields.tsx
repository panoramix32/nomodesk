"use client";
// The fields of the invitation, the user edit and the associate forms. The rate is typed in euros and echoed back as the
// amount it is read as ("1.500" is 1.500,00 euros), with the rule that a new rate applies to entries logged from now on.
import { formatMoney } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import type { RefObject } from "react";
import { Field, TextInput } from "@/components/ui";
import { cleanText, LIMITS, type Draft, type FormKind, type PersonField } from "./form";
import { parseRate } from "./rate";

export type FieldErrors = Partial<Record<PersonField, string>>;
export type FieldRefs = Partial<Record<PersonField, RefObject<HTMLInputElement | null>>>;

export interface PersonFieldsProps {
  kind: FormKind;
  draft: Draft;
  errors: FieldErrors;
  refs: FieldRefs;
  onChange: (field: PersonField, value: string) => void;
}

/** The fields each form shows, in order. */
export function fieldsOf(kind: FormKind): PersonField[] {
  if (kind === "external") return ["fullName", "roleTitle", "email"];
  if (kind === "invite") return ["fullName", "email", "initials", "roleTitle", "office", "rate"];
  return ["fullName", "initials", "roleTitle", "office", "rate"];
}

export function PersonFields({ kind, draft, errors, refs, onChange }: PersonFieldsProps) {
  const t = useTranslations("settingsUsers.fields");
  const parsedRate = cleanText(draft.rate) === "" ? null : parseRate(draft.rate);

  function text(
    field: Exclude<PersonField, "rate">,
    options: { required?: boolean; type?: string; autoComplete?: string; hint?: string } = {},
  ) {
    return (
      <Field
        key={field}
        label={field === "roleTitle" && kind === "external" ? t("roleTitleExternal") : t(field)}
        required={options.required ?? false}
        optional={!options.required}
        {...(options.hint ? { hint: options.hint } : {})}
        {...(errors[field] ? { error: errors[field] } : {})}
      >
        <TextInput
          ref={refs[field]}
          value={draft[field]}
          type={options.type ?? "text"}
          maxLength={LIMITS[field]}
          autoComplete={options.autoComplete ?? "off"}
          spellCheck={field === "email" ? false : undefined}
          onChange={(event) => onChange(field, event.target.value)}
        />
      </Field>
    );
  }

  return (
    <div className="usr-fields">
      {fieldsOf(kind).map((field) => {
        switch (field) {
          case "fullName":
            return text("fullName", { required: true, autoComplete: "off" });
          case "email":
            return text("email", {
              required: kind === "invite",
              type: "email",
              ...(kind === "invite" ? { hint: t("emailHint") } : {}),
            });
          case "initials":
            return text("initials", {
              required: kind === "edit",
              ...(kind === "invite" ? { hint: t("initialsHint") } : {}),
            });
          case "roleTitle":
            return text("roleTitle");
          case "office":
            return text("office");
          case "rate":
            return (
              <Field
                key="rate"
                label={t("rate")}
                {...(errors.rate ? { error: errors.rate } : {})}
                hint={
                  <>
                    {parsedRate?.ok ? (
                      <span className="usr-echo">{t("rateParsed", { amount: formatMoney(parsedRate.cents) })}</span>
                    ) : null}
                    <span className="usr-echo">{t("rateHint")}</span>
                    <span className="usr-echo">{t("rateFromNow")}</span>
                  </>
                }
              >
                <TextInput
                  ref={refs.rate}
                  value={draft.rate}
                  size={11}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder={t("ratePlaceholder")}
                  onChange={(event) => onChange("rate", event.target.value)}
                />
              </Field>
            );
          default:
            return null;
        }
      })}
    </div>
  );
}
