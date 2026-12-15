"use client";
import type { MatterPageResponse } from "@nomodesk/shared";
import { dropboxUrl, formatMinutes } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { WhoBadge } from "@/components/ui";
import { ExternalLink } from "../ExternalLink";
import { LinkIcon } from "../icons";
import { NamedDates } from "./NamedDates";
import "./sidebar.css";

export interface MatterSidebarProps {
  page: MatterPageResponse;
}

/** The left column: client, counterparty, people (lead first), billable time and the Dropbox link. */
export function MatterSidebar({ page }: MatterSidebarProps) {
  const t = useTranslations("matter.sidebar");
  const common = useTranslations("common");
  const { matter, client, people, time } = page;
  return (
    <section className="mt-margin mt-left" aria-label={t("label")}>
      <section>
        <h2>{t("client")}</h2>
        <Link href={`/clients/${client.id}`}>{client.name}</Link>
      </section>
      {matter.counterparty ? (
        <section>
          <h2>{t("counterparty")}</h2>
          <div className="small mt-wrap">{matter.counterparty}</div>
        </section>
      ) : null}
      <section>
        <h2>{t("people")}</h2>
        <ul className="mt-people">
          {people.map((person) => {
            const external = person.kind === "external";
            const role = person.isLead ? t("leadRole") : person.roleTitle;
            return (
              <li key={person.id}>
                <WhoBadge initials={person.initials} name={person.fullName} external={external} />
                <div className="small">
                  <span className="mt-wrap">{person.fullName}</span>
                  <div className="muted mt-wrap">
                    {[role, external ? common("externalPerson") : null].filter(Boolean).join(" · ")}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <NamedDates page={page} />
      <section>
        <h2>{t("time")}</h2>
        <div className="num">{t("billable", { minutes: formatMinutes(time.billableMinutes) })}</div>
        <div className="small muted">{t("fromEntries", { count: time.eventCount })}</div>
      </section>
      <section>
        <h2>{t("documents")}</h2>
        {matter.dropboxRef ? (
          <ExternalLink href={dropboxUrl(matter.dropboxRef)} className="mt-file">
            <LinkIcon />
            <span>{t("dropbox")}</span>
          </ExternalLink>
        ) : (
          <p className="small muted">{t("noDropbox")}</p>
        )}
      </section>
    </section>
  );
}
