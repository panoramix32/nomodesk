import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import "@/features/auth/auth.css";
import { ReadyScreen } from "@/features/auth/ReadyScreen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.ready");
  return { title: t("metaTitle") };
}

/** S-WEB-2, the office is ready (first sign-in only). */
export default function ReadyPage() {
  return <ReadyScreen />;
}
