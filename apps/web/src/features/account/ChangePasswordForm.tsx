"use client";
import { isApiError } from "@nomodesk/api-client";
import { useTranslations } from "next-intl";
import { useRef, useState, type FormEvent } from "react";
import { Button, Field, TextInput } from "@/components/ui";
import { api } from "@/lib/api";
import {
  hasErrors,
  PASSWORD_MAX,
  PASSWORD_MIN,
  validateNewPassword,
  type NewPasswordErrors,
} from "@/features/auth/validation";

type FormError = "wrongCurrent" | "rateLimited" | "generic";

/** Better Auth answers a wrong current password with `INVALID_PASSWORD` (400). */
export function changePasswordErrorOf(error: unknown): FormError {
  if (isApiError(error)) {
    if (error.code === "auth.invalid-password") return "wrongCurrent";
    if (error.status === 429) return "rateLimited";
  }
  return "generic";
}

/**
 * Change password (S-WEB-17): the current password, then the new one twice. Success is announced in a status region and
 * the fields are emptied; the API ends the person's other sessions.
 */
export function ChangePasswordForm({ email }: { email: string }) {
  const t = useTranslations("account.password");
  const p = useTranslations("auth.password");
  const currentRef = useRef<HTMLInputElement>(null);
  const freshRef = useRef<HTMLInputElement>(null);
  const repeatRef = useRef<HTMLInputElement>(null);
  const [current, setCurrent] = useState("");
  const [fresh, setFresh] = useState("");
  const [repeat, setRepeat] = useState("");
  const [currentError, setCurrentError] = useState(false);
  const [errors, setErrors] = useState<NewPasswordErrors>({});
  const [formError, setFormError] = useState<FormError | null>(null);
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  const limits = { min: PASSWORD_MIN, max: PASSWORD_MAX };

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const missingCurrent = current === "";
    const found = validateNewPassword(fresh, repeat);
    setCurrentError(missingCurrent);
    setErrors(found);
    setFormError(null);
    setStatus("");
    if (missingCurrent || hasErrors(found)) {
      (missingCurrent ? currentRef : found.password ? freshRef : repeatRef).current?.focus();
      return;
    }
    setPending(true);
    try {
      await api.changePassword(current, fresh);
      setCurrent("");
      setFresh("");
      setRepeat("");
      setStatus(t("changed"));
    } catch (error) {
      const kind = changePasswordErrorOf(error);
      setFormError(kind);
      if (kind === "wrongCurrent") {
        setCurrent("");
        currentRef.current?.focus();
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="acct-form"
      noValidate
      onSubmit={(event) => void onSubmit(event)}
      aria-labelledby="acct-password-title"
    >
      <h2 id="acct-password-title">{t("title")}</h2>
      <p className="acct-lead">{t("lead", limits)}</p>
      {formError ? (
        <p className="auth-alert" role="alert">
          {t(`errors.${formError}`)}
        </p>
      ) : null}
      {/* Tells password managers which account the new password belongs to. */}
      <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
      <Field label={t("current")} error={currentError ? p("required") : undefined}>
        <TextInput
          ref={currentRef}
          type="password"
          name="current-password"
          autoComplete="current-password"
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
        />
      </Field>
      <Field label={t("new")} error={errors.password ? p(errors.password, limits) : undefined}>
        <TextInput
          ref={freshRef}
          type="password"
          name="new-password"
          autoComplete="new-password"
          value={fresh}
          onChange={(event) => setFresh(event.target.value)}
        />
      </Field>
      <Field label={t("repeat")} error={errors.repeat ? p(errors.repeat, limits) : undefined}>
        <TextInput
          ref={repeatRef}
          type="password"
          name="repeat-password"
          autoComplete="new-password"
          value={repeat}
          onChange={(event) => setRepeat(event.target.value)}
        />
      </Field>
      <Button type="submit" variant="primary" aria-disabled={pending || undefined}>
        {t("submit")}
      </Button>
      <p className="acct-status" role="status">
        {status}
      </p>
    </form>
  );
}
