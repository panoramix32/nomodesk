"use client";
import type { MatterPageResponse } from "@nomodesk/shared";
import { formatDate } from "@nomodesk/shared";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, Notice } from "@/components/ui";
import { useMe } from "@/lib/me";
import { useProblemText } from "../steps/problemText";
import { ArchiveDialog } from "./ArchiveDialog";
import { EditMatterDialog } from "./EditMatterDialog";
import { useReopenMatter } from "./mutations";
import "./header.css";

export interface MatterHeaderProps {
  page: MatterPageResponse;
}

/**
 * Breadcrumb, code, category, archive date and title of the matter, the matter's own controls (edit, archive or reopen;
 * nothing but "reopen" on an archived matter) and, right after a matter was opened (`?opened=1`), the notice that says so.
 */
export function MatterHeader({ page }: MatterHeaderProps) {
  const t = useTranslations("matter");
  const nav = useTranslations("common.nav");
  const problems = useProblemText();
  const toast = useToast();
  const me = useMe();
  const search = useSearchParams();
  const reopen = useReopenMatter(page.matter.id);
  const [dialog, setDialog] = useState<"edit" | "archive" | null>(null);
  const sending = useRef(false);
  const { matter } = page;
  const archived = matter.status === "archived";
  const openedNow = search.get("opened") === "1" && !archived;
  const openSteps = page.chains.flatMap((chain) => chain.steps).filter((step) => step.status === "open").length;

  function reopenMatter() {
    if (sending.current) return;
    sending.current = true;
    reopen.mutate(undefined, {
      onSuccess: () => toast.show(t("actions.reopened")),
      onSettled: () => {
        sending.current = false;
      },
    });
  }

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
        <div className="mt-headactions">
          {archived ? (
            <Button size="sm" aria-busy={reopen.isPending || undefined} onClick={reopenMatter}>
              {t("actions.reopen")}
            </Button>
          ) : (
            <>
              <Button size="sm" onClick={() => setDialog("edit")}>
                {t("actions.edit")}
              </Button>
              <Button size="sm" onClick={() => setDialog("archive")}>
                {t("actions.archive")}
              </Button>
            </>
          )}
        </div>
      </div>
      {reopen.isError ? (
        <div className="mt-fail mt-headfail" role="alert">
          <span>
            {t("actions.reopenFailed")} {problems.ofError(reopen.error, "")}
          </span>
          <Button variant="link" size="sm" disabled={reopen.isPending} onClick={reopenMatter}>
            {t("actions.retry")}
          </Button>
          <Button variant="link" size="sm" onClick={() => reopen.reset()}>
            {t("actions.dismiss")}
          </Button>
        </div>
      ) : null}
      {openedNow ? (
        <Notice role="status">
          {matter.templateName ? (
            <>
              <b>{t("opened.withTemplate", { template: matter.templateName })}</b>{" "}
              {t("opened.withTemplateBody", { count: openSteps })}
            </>
          ) : (
            <>
              <b>{t("opened.plain")}</b> {t("opened.plainBody")}
            </>
          )}
        </Notice>
      ) : null}
      {dialog === "edit" ? (
        <EditMatterDialog page={page} isAdmin={me.data?.person.isAdmin === true} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === "archive" ? <ArchiveDialog page={page} onClose={() => setDialog(null)} /> : null}
    </>
  );
}
