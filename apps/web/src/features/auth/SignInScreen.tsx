import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { SignInForm } from "./SignInForm";

/**
 * S-WEB-1: the ink panel with the product promise on the left, the form on the right; one column below 820px. The
 * prototype's office line under the promise is practice data, which a public page has no source for, so it is left out.
 */
export function SignInScreen() {
  const t = useTranslations("auth.signIn");
  const app = useTranslations("common");
  return (
    <div className="signin">
      <div className="signin-l">
        <p className="signin-mark">{app("appName")}</p>
        <div>
          <h1>{t("headline")}</h1>
          <p className="signin-q">{t("pitch")}</p>
          <p className="signin-q">{t("pitchToday")}</p>
        </div>
        <span aria-hidden="true" />
      </div>
      <div className="signin-r">
        <Suspense>
          <SignInForm />
        </Suspense>
      </div>
    </div>
  );
}
