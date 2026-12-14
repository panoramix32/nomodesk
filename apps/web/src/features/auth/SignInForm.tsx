"use client";
import { isApiError } from "@nomodesk/api-client";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState, type FormEvent } from "react";
import { Button, Field, TextInput } from "@/components/ui";
import { api } from "@/lib/api";
import { ME_QUERY_KEY } from "@/lib/me";
import { postSignInPath } from "./redirect";
import { hasErrors, validateSignIn, type SignInErrors } from "./validation";

type FormError = "invalid" | "rateLimited" | "generic";

function formErrorOf(error: unknown): FormError {
  if (isApiError(error)) {
    if (error.status === 401 || error.code === "auth.invalid-email-or-password") return "invalid";
    if (error.status === 429) return "rateLimited";
  }
  return "generic";
}

/**
 * S-WEB-1, the form. Empty on load (never prefilled, SPEC §13). Checks both fields before sending anything; a wrong
 * email or password is announced as an alert, the password is cleared and focused. After signing in the first page is
 * the ready screen on the first login, otherwise `next` (same-origin only) or the Today screen.
 */
export function SignInForm() {
  const t = useTranslations("auth.signIn");
  const router = useRouter();
  const search = useSearchParams();
  const queryClient = useQueryClient();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<SignInErrors>({});
  const [formError, setFormError] = useState<FormError | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const found = validateSignIn({ email, password });
    setErrors(found);
    setFormError(null);
    if (hasErrors(found)) {
      (found.email ? emailRef : passwordRef).current?.focus();
      return;
    }

    setPending(true);
    try {
      await api.signIn(email.trim(), password);
    } catch (error) {
      setPending(false);
      setFormError(formErrorOf(error));
      setPassword("");
      passwordRef.current?.focus();
      return;
    }

    try {
      // A 401 from before signing in may be cached: ask again with the new session.
      queryClient.removeQueries({ queryKey: ME_QUERY_KEY });
      const me = await queryClient.fetchQuery({ queryKey: ME_QUERY_KEY, queryFn: () => api.request("me") });
      router.replace(postSignInPath(me.firstLogin, search.get("next")));
    } catch {
      setPending(false);
      setFormError("generic");
    }
  }

  return (
    <form className="auth-form" noValidate onSubmit={(event) => void onSubmit(event)} aria-labelledby="signin-title">
      <h2 id="signin-title" className="auth-title">
        {t("title")}
      </h2>
      <p className="auth-lead">{t("lead")}</p>
      {formError ? (
        <p className="auth-alert" role="alert">
          {t(`errors.${formError}`)}
        </p>
      ) : null}
      <Field label={t("email")} error={errors.email ? t(`errors.${errors.email}`) : undefined}>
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
      <Field label={t("password")} error={errors.password ? t(`errors.${errors.password}`) : undefined}>
        <TextInput
          ref={passwordRef}
          type="password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>
      <Button type="submit" variant="primary" size="lg" className="auth-submit" aria-disabled={pending || undefined}>
        {t("submit")}
      </Button>
      <p className="auth-aside">
        <Link href="/forgot-password">{t("forgot")}</Link>
      </p>
    </form>
  );
}
