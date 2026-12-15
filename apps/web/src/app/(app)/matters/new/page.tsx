import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NewMatterScreen } from "@/features/new-matter/NewMatterScreen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("newMatter");
  return { title: t("documentTitle") };
}

interface NewMatterPageProps {
  searchParams: Promise<{ clientId?: string | string[] }>;
}

/** The new matter page. `?clientId=` (from the client card) presets the client; the screen itself is a client component. */
export default async function NewMatterPage({ searchParams }: NewMatterPageProps) {
  const { clientId } = await searchParams;
  return <NewMatterScreen initialClientId={Array.isArray(clientId) ? clientId[0] : clientId} />;
}
