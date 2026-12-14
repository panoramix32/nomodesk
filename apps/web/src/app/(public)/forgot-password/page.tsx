import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ForgotPasswordScreen } from "@/features/auth/ForgotPasswordScreen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.forgot");
  return { title: t("metaTitle") };
}

/** S-WEB-18, request a reset link. */
export default function ForgotPasswordPage() {
  return <ForgotPasswordScreen />;
}
