"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRef, useState, type FormEvent } from "react";
import { Button, Field, QueryBoundary, TextInput } from "@/components/ui";
import { api } from "@/lib/api";
import { usePublicConfig } from "@/lib/config";
import { validateEmail } from "./validation";

/** The page that receives the reset link's `?token=` (SPEC §6: the same page serves invitations). */
export function resetPageUrl(origin: string): string {
  return `${origin}/reset-password`;
}

function RequestLinkForm() {
  const t = useTranslations("auth.forgot");
  const field = useTranslations("auth.signIn.errors");
  const emailRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<"emailRequired" | "emailInvalid" | undefined>(undefined);
  const [state, setState] = useState<"idle" | "pending" | "sent" | "failed">("idle");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "pending") return;
    const found = validateEmail(email);
    setError(found);
    if (found) {
      emailRef.current?.focus();
      return;
    }
    setState("pending");
    try {
      await api.requestPasswordReset(email.trim(), resetPageUrl(window.location.origin));
      setState("sent");
    } catch {
      setState("failed");
    }
  }

  if (state === "sent") {
    return (
      <p className="auth-done" role="status">
        {t("sent")}
      </p>
    );
  }

  return (
    <form noValidate onSubmit={(event) => void onSubmit(event)} aria-labelledby="forgot-title">
      <p className="auth-lead">{t("lead")}</p>
      {state === "failed" ? (
        <p className="auth-alert" role="alert">
          {t("errors.generic")}
        </p>
      ) : null}
      <Field label={t("email")} error={error ? field(error) : undefined}>
        <TextInput
          ref={emailRef}
          type="email"
          name="email"
          autoComplete="username"
          inputMode="email"
          spellCheck={false}
          autoCapitalize="none"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>
      <Button
        type="submit"
        variant="primary"
        size="lg"
        className="auth-submit"
        aria-disabled={state === "pending" || undefined}
      >
        {t("submit")}
      </Button>
    </form>
  );
}

/**
 * S-WEB-18, first half. With mail enabled (GET /config) it asks for the email and always gives the same answer, whether
 * or not the address exists. With mail disabled there is no form: the visitor is told to ask the office's administrator.
 */
export function ForgotPasswordScreen() {
  const t = useTranslations("auth.forgot");
  const config = usePublicConfig();
  return (
    <div className="auth-card">
      <h1 id="forgot-title" className="auth-title">
        {t("title")}
      </h1>
      <QueryBoundary query={config}>
        {(flags) => (flags.mailEnabled ? <RequestLinkForm /> : <p className="auth-lead">{t("mailDisabled")}</p>)}
      </QueryBoundary>
      <p className="auth-aside">
        <Link href="/signin">{t("back")}</Link>
      </p>
    </div>
  );
}
