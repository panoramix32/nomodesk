"use client";
import type { MeResponse, PracticeSummaryResponse } from "@nomodesk/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useRef, type ReactNode } from "react";
import { LinkButton, QueryBoundary } from "@/components/ui";
import { useIsAdmin } from "@/features/settings/shell/useIsAdmin";
import { api } from "@/lib/api";
import { ME_QUERY_KEY, useMe } from "@/lib/me";
import { HOME_PATH } from "./redirect";

export const PRACTICE_SUMMARY_QUERY_KEY = ["practice", "summary"] as const;

const big = (chunks: ReactNode) => <span className="ready-big">{chunks}</span>;

/** Records once that the ready screen was shown (POST /me/ready-seen), so the next sign-in goes straight to the Today screen. */
function useMarkReadySeen(firstLogin: boolean | undefined) {
  const queryClient = useQueryClient();
  const sent = useRef(false);
  const { mutate } = useMutation({
    mutationFn: () => api.request("meReadySeen"),
    onSuccess: () => {
      queryClient.setQueryData<MeResponse>(ME_QUERY_KEY, (me) => (me ? { ...me, firstLogin: false } : me));
    },
    // Not recorded: nothing blocks the person (the link to the Today screen keeps working), and the ready screen
    // simply shows again on the next sign-in. The failure is handled here so it never surfaces as an unhandled error.
    onError: () => {},
  });
  useEffect(() => {
    if (!firstLogin || sent.current) return;
    sent.current = true;
    mutate();
  }, [firstLogin, mutate]);
}

/** How many names each of the first two panels lists; the rest is counted in one "and N more" line (SPEC §4.11). */
const CATEGORIES_SHOWN = 7;
const TEMPLATES_SHOWN = 6;

function NameList({ names, shown, item }: { names: string[]; shown: number; item?: (name: string) => string }) {
  const t = useTranslations("auth.ready");
  const rest = names.length - shown;
  return (
    <ul className="ready-list">
      {names.slice(0, shown).map((name) => (
        <li key={name}>{item ? item(name) : name}</li>
      ))}
      {rest > 0 ? <li className="muted">{t("more", { count: rest })}</li> : null}
    </ul>
  );
}

/**
 * What to do in a practice without categories (as `create-admin` leaves it): an administrator is pointed to the section,
 * anyone else is told to ask one and gets no link under /settings. Nothing while the role is unknown (SPEC §4.11).
 */
function NoCategoriesGuidance() {
  const t = useTranslations("auth.ready");
  const admin = useIsAdmin();
  if (admin === undefined) return null;
  return (
    <p className="ready-list">
      {admin ? (
        <>
          {t("noCategoriesAdminLead")} <Link href="/settings/categories">{t("noCategoriesAdminLink")}</Link>
        </>
      ) : (
        t("noCategoriesAsk")
      )}
    </p>
  );
}

function Counts({ summary }: { summary: PracticeSummaryResponse }) {
  const t = useTranslations("auth.ready");
  const { categories, templates, matters, clients, activeMatters, archivedMatters } = summary.counts;
  return (
    <ul className="ready-cols" aria-label={t("countsLabel")}>
      <li className="ready-panel">
        {t.rich("categories", { count: categories, big })}
        {categories === 0 ? (
          <NoCategoriesGuidance />
        ) : (
          <NameList names={summary.categoryNames} shown={CATEGORIES_SHOWN} item={(name) => t("categoryItem", { name })} />
        )}
      </li>
      <li className="ready-panel">
        {t.rich("templates", { count: templates, big })}
        <NameList names={summary.templateNames} shown={TEMPLATES_SHOWN} />
      </li>
      <li className="ready-panel">
        {t.rich("matters", { matters, clients, big })}
        <ul className="ready-list">
          <li>{t("active", { count: activeMatters })}</li>
          <li>{t("archived", { count: archivedMatters })}</li>
        </ul>
      </li>
    </ul>
  );
}

/**
 * S-WEB-2, shown once, on the first sign-in: what the office already holds (GET /practice/summary) and the way into
 * the Today screen. The screen marks itself seen as soon as it is shown.
 */
export function ReadyScreen() {
  const t = useTranslations("auth.ready");
  const me = useMe();
  useMarkReadySeen(me.data?.firstLogin);
  const summary = useQuery({
    queryKey: PRACTICE_SUMMARY_QUERY_KEY,
    queryFn: () => api.request("practiceSummary"),
  });

  return (
    <div className="ready">
      <p className="kicker">{t("kicker")}</p>
      <h1>{t("title")}</h1>
      {/* The lead says the taxonomy is loaded: true only once the summary has answered with at least one category. */}
      <p className="ready-lead">{summary.data?.counts.categories === 0 ? t("leadEmpty") : t("lead")}</p>
      <QueryBoundary query={summary}>{(data) => <Counts summary={data} />}</QueryBoundary>
      <div className="ready-cta">
        <LinkButton variant="primary" size="lg" href={HOME_PATH}>
          {t("open")}
        </LinkButton>
        <span className="small muted">{t("after")}</span>
      </div>
    </div>
  );
}
