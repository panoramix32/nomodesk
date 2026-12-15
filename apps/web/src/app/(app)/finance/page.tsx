import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { FinanceScreen } from "@/features/finance/FinanceScreen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance");
  return { title: t("documentTitle") };
}

/** Finance: the page only frames the client screen; the figures come through the API client. */
export default function FinancePage() {
  return <FinanceScreen />;
}
