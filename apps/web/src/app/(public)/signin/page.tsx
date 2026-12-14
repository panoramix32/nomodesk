import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SignInScreen } from "@/features/auth/SignInScreen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.signIn");
  return { title: t("metaTitle") };
}

/** S-WEB-1, sign in. */
export default function SignInPage() {
  return <SignInScreen />;
}
