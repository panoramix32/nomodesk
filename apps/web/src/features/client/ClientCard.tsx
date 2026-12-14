"use client";
import type { ClientCardResponse } from "@nomodesk/shared";
import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { EmptyState, LinkButton, QueryBoundary, Skeleton } from "@/components/ui";
import { BusinessDateNotice } from "@/features/register/BusinessDateNotice";
import { useBusinessDate, useOfficeToday } from "@/features/register/queries";
import { ArchiveLedger } from "./ArchiveLedger";
import { ClientActions } from "./ClientActions";
import { ClientDangerZone } from "./ClientDangerZone";
import { ClientMargin } from "./ClientMargin";
import { ClientSummary } from "./ClientSummary";
import { FolderCard } from "./FolderCard";
import { isClientNotFound } from "./clientErrors";
import { useClientCard, usePeopleNames } from "./queries";
import styles from "./client.module.css";

/** The client card (S-WEB-7): cover with the status sentence, folder cards, archive ledger, contact margin. */
export function ClientCard({ clientId }: { clientId: string }) {
  const query = useClientCard(clientId);
  // Both reads start together. The card waits for the business date to settle (answered or failed) so that it never
  // paints a deadline in plain words and then rewrites it; when the date failed, the card shows plain dates and a notice.
  const date = useOfficeToday();
  // Once the date has settled the card stays up: a retry of a failed date must not put the skeleton back.
  const [dateSettled, setDateSettled] = useState(false);
  if (!date.isPending && !dateSettled) setDateSettled(true);
  if (query.isError && isClientNotFound(query.error)) return <ClientNotFound />;
  return (
    <QueryBoundary query={query}>
      {(card) => (!dateSettled ? <Skeleton /> : <ClientCardBody card={card} />)}
    </QueryBoundary>
  );
}

function ClientNotFound() {
  const t = useTranslations("client");
  const common = useTranslations("common");
  return (
    <>
      <div className="ph">
        <h1>{t("notFound")}</h1>
      </div>
      <LinkButton href="/register">{common("nav.register")}</LinkButton>
    </>
  );
}

function ClientCardBody({ card }: { card: ClientCardResponse }) {
  const t = useTranslations("client");
  const common = useTranslations("common");
  const today = useBusinessDate();
  const leads = usePeopleNames();
  const { client, activeMatters, archivedMatters } = card;
  const meta = [
    t(`types.${client.type}`),
    client.city && client.city.trim() !== "" ? client.city : "—",
    ...(client.clientSince ? [t("since", { year: client.clientSince })] : []),
  ].join(" · ");

  return (
    <>
      <div className="kicker">
        <Link href="/register">{common("nav.register")}</Link> › {t("crumb")}
      </div>
      <BusinessDateNotice />
      <div className={styles.cover}>
        <div className={styles.coverHead}>
          <h1>{client.name}</h1>
          <span className={styles.actions}>
            <ClientActions client={client} hasActiveMatter={activeMatters.length > 0} />
          </span>
        </div>
        <div className="small muted">{meta}</div>
        <ClientSummary card={card} today={today} />
      </div>
      <div className={styles.cgrid}>
        <div>
          <h2>{t("active.title")}</h2>
          <div className={styles.folders}>
            {activeMatters.length > 0 ? (
              activeMatters.map((matter) => (
                <FolderCard key={matter.id} matter={matter} today={today} leadName={leads.get(matter.leadPersonId)} />
              ))
            ) : (
              <EmptyState>{t("active.empty")}</EmptyState>
            )}
          </div>
          <h2 className={styles.archiveTitle}>{t("archive.title")}</h2>
          <ArchiveLedger matters={archivedMatters} />
        </div>
        <ClientMargin client={client} />
      </div>
      <ClientDangerZone client={client} />
    </>
  );
}
