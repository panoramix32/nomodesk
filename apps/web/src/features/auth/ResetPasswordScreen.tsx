"use client";
import { isApiError } from "@nomodesk/api-client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState, type FormEvent } from "react";
import { Button, Field, TextInput } from "@/components/ui";
import { api } from "@/lib/api";
import { hasErrors, PASSWORD_MAX, PASSWORD_MIN, validateNewPassword, type NewPasswordErrors } from "./validation";

type Outcome = "idle" | "pending" | "done" | "invalidToken" | "failed";

/** A token the API refuses (expired, used, unknown) answers 400 with Better Auth's `INVALID_TOKEN`. */
function isTokenProblem(error: unknown): boolean {
  return isApiError(error) && (error.code === "auth.invalid-token" || error.status === 400);
}

/**
 * S-WEB-18, second half: `/reset-password?token=` from the recovery or the invitation email. The new password is
 * entered twice; on success the visitor is sent to sign in with it (Better Auth revokes the other sessions).
 */
export function ResetPasswordScreen() {
  const t = useTranslations("auth.reset");
  const p = useTranslations("auth.password");
  const token = useSearchParams().get("token") ?? "";
  const passwordRef = useRef<HTMLInputElement>(null);
  const repeatRef = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [errors, setErrors] = useState<NewPasswordErrors>({});
  const [outcome, setOutcome] = useState<Outcome>("idle");
  const limits = { min: PASSWORD_MIN, max: PASSWORD_MAX };

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (outcome === "pending") return;
    const found = validateNewPassword(password, repeat);
    setErrors(found);
    if (hasErrors(found)) {
      (found.password ? passwordRef : repeatRef).current?.focus();
      return;
    }
    setOutcome("pending");
    try {
      await api.resetPassword(token, password);
      setOutcome("done");
    } catch (error) {
      setOutcome(isTokenProblem(error) ? "invalidToken" : "failed");
    }
  }

  let body;
  if (!token) {
    body = (
      <>
        <p className="auth-lead">{t("missingToken")}</p>
        <p className="auth-aside">
          <Link href="/forgot-password">{t("requestNew")}</Link>
        </p>
      </>
    );
  } else if (outcome === "done") {
    body = (
      <>
        <p className="auth-done" role="status">
          {t("done")}
        </p>
        <p className="auth-aside">
          <Link href="/signin">{t("toSignIn")}</Link>
        </p>
      </>
    );
  } else if (outcome === "invalidToken") {
    body = (
      <>
        <p className="auth-alert" role="alert">
          {t("invalidToken")}
        </p>
        <p className="auth-aside">
          <Link href="/forgot-password">{t("requestNew")}</Link>
        </p>
      </>
    );
  } else {
    body = (
      <form noValidate onSubmit={(event) => void onSubmit(event)} aria-labelledby="reset-title">
        <p className="auth-lead">{t("lead", limits)}</p>
        {outcome === "failed" ? (
          <p className="auth-alert" role="alert">
            {t("errors.generic")}
          </p>
        ) : null}
        <Field label={t("newPassword")} error={errors.password ? p(errors.password, limits) : undefined}>
          <TextInput
            ref={passwordRef}
            type="password"
            name="new-password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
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
        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="auth-submit"
          aria-disabled={outcome === "pending" || undefined}
        >
          {t("submit")}
        </Button>
      </form>
    );
  }

  return (
    <div className="auth-card">
      <h1 id="reset-title" className="auth-title">
        {t("title")}
      </h1>
      {body}
    </div>
  );
}
