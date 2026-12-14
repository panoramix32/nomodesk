import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import "@/features/account/account.css";
import "@/features/auth/auth.css";
import { AccountScreen } from "@/features/account/AccountScreen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("account");
  return { title: t("metaTitle") };
}

/** S-WEB-17, the signed-in person's account page. */
export default function AccountPage() {
  return <AccountScreen />;
}
