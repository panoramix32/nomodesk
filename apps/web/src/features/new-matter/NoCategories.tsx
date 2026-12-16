"use client";
// A practice without categories (SPEC §4.11, as `create-admin` leaves it): the notice takes the place of the category index.
// An administrator is pointed to the categories section of the settings; anyone else is told to ask one and gets no link under /settings (the
// section would show that person nothing to change). While the role is unknown neither is shown.
import Link from "next/link";
import { useTranslations } from "next-intl";
import { EmptyState } from "@/components/ui";

export interface NoCategoriesProps {
  /** True for an administrator, false for anyone else, undefined while GET /me has not answered. */
  admin: boolean | undefined;
}

export function NoCategories({ admin }: NoCategoriesProps) {
  const t = useTranslations("newMatter.noCategories");
  return (
    <EmptyState
      action={
        admin === true ? (
          <span>
            {t("adminLead")} <Link href="/settings/categories">{t("adminLink")}</Link>
          </span>
        ) : admin === false ? (
          <span>{t("askAdmin")}</span>
        ) : null
      }
    >
      {t("notice")}
    </EmptyState>
  );
}
