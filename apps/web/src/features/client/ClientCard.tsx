"use client";
import type { ClientCardResponse } from "@nomodesk/shared";
import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { EmptyState, LinkButton, QueryBoundary } from "@/components/ui";
import { ArchiveLedger } from "./ArchiveLedger";
import { ClientActions } from "./ClientActions";
import { ClientDangerZone } from "./ClientDangerZone";
import { ClientMargin } from "./ClientMargin";
import { ClientSummary } from "./ClientSummary";
import { FolderCard } from "./FolderCard";
import { isClientNotFound } from "./clientErrors";
import { useClientCard } from "./queries";
import styles from "./client.module.css";

export interface ClientCardProps {
  clientId: string;
  /** The action inside the empty state of a client without an active matter (the new-matter button comes from its own card). */
  emptyAction?: ReactNode;
}

/**
 * The client card (S-WEB-7): cover with the status sentence, folder cards, archive ledger, contact margin. It is drawn
 * from the one answer of GET /clients/:id, in the order the API gave: the business date and each lead's name are in it.
 */
export function ClientCard({ clientId, emptyAction }: ClientCardProps) {
  const query = useClientCard(clientId);
  if (query.isError && isClientNotFound(query.error)) return <ClientNotFound />;
  return <QueryBoundary query={query}>{(card) => <ClientCardBody card={card} emptyAction={emptyAction} />}</QueryBoundary>;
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

function ClientCardBody({ card, emptyAction }: { card: ClientCardResponse; emptyAction: ReactNode }) {
  const t = useTranslations("client");
  const common = useTranslations("common");
  const { client, activeMatters, archivedMatters, businessDate: today } = card;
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
                <FolderCard key={matter.id} matter={matter} today={today} />
              ))
            ) : (
              <EmptyState action={emptyAction}>{t("active.empty")}</EmptyState>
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
