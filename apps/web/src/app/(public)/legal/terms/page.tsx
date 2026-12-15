import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LegalPage } from "@/features/legal/LegalPage";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("legal.meta");
  return { title: t("terms") };
}

/** S-WEB-20, terms. Public: no session, no request of its own. */
export default function TermsPage() {
  return <LegalPage page="terms" />;
}
