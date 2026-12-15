"use client";
import type { MatterPageResponse } from "@nomodesk/shared";
import { formatDate } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";

export interface MatterHeaderProps {
  page: MatterPageResponse;
}

/** Breadcrumb, code, category, archive date and title of the matter. */
export function MatterHeader({ page }: MatterHeaderProps) {
  const t = useTranslations("matter");
  const nav = useTranslations("common.nav");
  const { matter } = page;
  const archived = matter.status === "archived";
  return (
    <>
      <nav className="kicker" aria-label={t("breadcrumb.label")}>
        <Link href="/register">{nav("register")}</Link>
        {" › "}
        <span className="num">{matter.code}</span>
      </nav>
      <div className="ph mt-head">
        <div className="mt-headtext">
          <div className="mt-idline">
            <span className="num mt-code">{matter.code}</span>
            <span className="mt-cat">{t("category", { name: matter.categoryName })}</span>
            {archived && matter.closedOn ? (
              <span className="small muted">{t("archivedOn", { date: formatDate(matter.closedOn) })}</span>
            ) : null}
          </div>
          <h1>{matter.title}</h1>
        </div>
      </div>
    </>
  );
}
