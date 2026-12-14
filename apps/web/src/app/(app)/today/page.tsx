import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TodayScreen } from "@/features/today/TodayScreen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("today");
  return { title: t("documentTitle") };
}

/** The Today screen, the first screen after sign-in. The page only frames the client screen; data comes through the API client. */
export default function TodayPage() {
  return <TodayScreen />;
}
