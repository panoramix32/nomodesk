import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { MatterScreen } from "@/features/matter/MatterScreen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("matter");
  return { title: t("documentTitle") };
}

/** The matter page. The page only frames the client screen; the id comes from the route, data from the API client. */
export default function MatterPage() {
  return <MatterScreen />;
}
