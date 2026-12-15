"use client";
// The fields of a client, shared by the new-client form and the edit dialog. Each field shows its own error from the
// form (client checks or the API's answer); the first invalid field is focused by the form through `fieldRef`.
import type { ClientType } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useId, type ReactNode } from "react";
import { Field, TextInput } from "@/components/ui";
import type { ClientFormValues, TextField } from "./form";
import "./new-client.css";

export const NEW_CLIENT_TYPES: readonly ClientType[] = ["natural", "legal", "foreign_legal"];

export interface ClientFieldsProps {
  values: ClientFormValues;
  /** Message per invalid field. */
  errors: Partial<Record<TextField, string>>;
  onChange: (patch: Partial<ClientFormValues>) => void;
  /** Receives each text input, so the form can focus the first invalid one. */
  fieldRef: (field: TextField) => (element: HTMLInputElement | null) => void;
  /** The types offered (the type a client has is always among them). */
  types: readonly ClientType[];
  onNameBlur?: () => void;
  /** Shown under the name: the duplicate hint. */
  nameExtra?: ReactNode;
  /** Id of the element in `nameExtra` that describes the name field. */
  nameExtraId?: string;
}

export function ClientFields({ values, errors, onChange, fieldRef, types, onNameBlur, nameExtra, nameExtraId }: ClientFieldsProps) {
  const t = useTranslations("newClient");
  const group = useId();
  return (
    <>
      <Field
        label={
          <>
            {t("fields.name")} <span className="nc-req">{t("fields.required")}</span>
          </>
        }
        required
        error={errors.name}
      >
        <TextInput
          ref={fieldRef("name")}
          autoComplete="off"
          aria-describedby={nameExtraId}
          value={values.name}
          onChange={(event) => onChange({ name: event.target.value })}
          onBlur={onNameBlur}
        />
        {nameExtra}
      </Field>
      <fieldset className="nc-radios">
        <legend>{t("fields.type")}</legend>
        {types.map((type) => (
          <label key={type}>
            <input
              type="radio"
              name={`${group}-type`}
              value={type}
              checked={values.type === type}
              onChange={() => onChange({ type })}
            />
            {t(`types.${type}`)}
          </label>
        ))}
      </fieldset>
      <div className="fgrid">
        <Field label={t("fields.phone")} error={errors.phone}>
          <TextInput
            ref={fieldRef("phone")}
            type="tel"
            autoComplete="off"
            placeholder={t("fields.phonePlaceholder")}
            value={values.phone}
            onChange={(event) => onChange({ phone: event.target.value })}
          />
        </Field>
        <Field label={t("fields.email")} error={errors.email}>
          <TextInput
            ref={fieldRef("email")}
            type="email"
            autoComplete="off"
            value={values.email}
            onChange={(event) => onChange({ email: event.target.value })}
          />
        </Field>
        <Field label={t("fields.city")} error={errors.city}>
          <TextInput
            ref={fieldRef("city")}
            autoComplete="off"
            value={values.city}
            onChange={(event) => onChange({ city: event.target.value })}
          />
        </Field>
        <Field label={t("fields.taxId")} hint={t("fields.taxIdHint")} error={errors.taxId}>
          <TextInput
            ref={fieldRef("taxId")}
            inputMode="numeric"
            autoComplete="off"
            value={values.taxId}
            onChange={(event) => onChange({ taxId: event.target.value })}
          />
        </Field>
      </div>
      <Field label={t("fields.contact")} error={errors.contactName}>
        <TextInput
          ref={fieldRef("contactName")}
          autoComplete="off"
          placeholder={t("fields.contactPlaceholder")}
          value={values.contactName}
          onChange={(event) => onChange({ contactName: event.target.value })}
        />
      </Field>
      <Field label={t("fields.dropbox")} hint={t("fields.dropboxHint")} error={errors.dropboxRef}>
        <TextInput
          ref={fieldRef("dropboxRef")}
          autoComplete="off"
          placeholder={t("fields.dropboxPlaceholder")}
          value={values.dropboxRef}
          onChange={(event) => onChange({ dropboxRef: event.target.value })}
        />
      </Field>
    </>
  );
}
