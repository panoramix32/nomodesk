"use client";
// The data controls (privacy.controls) on the client card (S-WEB-22): the export of the client and its deletion, for administrators.
// Nothing renders while the role is unknown (GET /me pending or failed) or for anyone else; the API decides anyway.
import type { Client } from "@nomodesk/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { clientCardKey } from "@/features/client/queries";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import { DeleteClientDialog } from "./DeleteClientDialog";
import { DownloadStatus } from "./DownloadStatus";
import { clientExportFileName, IncompleteFileError, isCompleteZip } from "./download";
import { WarningIcon } from "./icons";
import { dropClientPages } from "./purge";
import { asBlob, useFileDownload } from "./useFileDownload";
import styles from "./privacy.module.css";

/** Where the person lands after a deletion: the register. */
export const AFTER_DELETE_HREF = "/register";

export function ClientDataControls({ client }: { client: Client }) {
  const me = useMe();
  if (me.data?.person.isAdmin !== true) return null;
  return <AdminDataControls client={client} ownerId={me.data.person.id} />;
}

function AdminDataControls({ client, ownerId }: { client: Client; ownerId: string }) {
  const t = useTranslations("privacy");
  const router = useRouter();
  const queryClient = useQueryClient();
  const titleId = useId();
  const [deleting, setDeleting] = useState(false);
  const deleted = useRef<string[] | null>(null);
  const unknownOutcomeRef = useRef<string | null>(null);

  // The card the page already holds (counts, business date): read from the cache, never requested from here.
  const card = useQuery({
    queryKey: clientCardKey(client.id),
    queryFn: () => api.request("clientCard", { params: { clientId: client.id } }),
    enabled: false,
  }).data;

  const exporter = useFileDownload(async () => {
    const blob = asBlob(await api.request("clientExport", { params: { clientId: client.id } }));
    if (!(await isCompleteZip(blob))) throw new IncompleteFileError();
    return { blob, fileName: clientExportFileName(client.name, card?.businessDate) };
  });

  // The card's own queries go once the page has been left: dropping them under the mounted card would read it again.
  useEffect(() => {
    const clientId = client.id;
    return () => {
      if (deleted.current) dropClientPages(queryClient, clientId, deleted.current);
    };
  }, [queryClient, client.id]);

  function onDeleted(matterIds: string[]) {
    deleted.current = matterIds;
    setDeleting(false);
    router.replace(AFTER_DELETE_HREF);
  }

  return (
    <section className={styles.zone} aria-labelledby={titleId}>
      <h2 id={titleId}>{t("controls.title")}</h2>
      <p className={styles.lead}>{t("controls.lead")}</p>
      <div className={styles.grid}>
        <div className={styles.block}>
          <h3>{t("export.heading")}</h3>
          <p>{t("export.body")}</p>
          <p className={styles.warning}>{t("export.warning")}</p>
          <Button onClick={() => void exporter.start()} aria-disabled={exporter.state.status === "busy" || undefined}>
            {t("export.action")}
          </Button>
          <DownloadStatus state={exporter.state} texts="export" />
        </div>
        <div className={`${styles.block} ${styles.danger}`}>
          <h3>
            {t("delete.heading")}
            <span className={styles.tag}>
              <WarningIcon className={styles.icon} />
              {t("delete.irreversibleTag")}
            </span>
          </h3>
          <p>{t("delete.body")}</p>
          <Button className={styles.dangerButton} onClick={() => setDeleting(true)}>
            {t("delete.open")}
          </Button>
        </div>
      </div>
      {deleting ? (
        <DeleteClientDialog
          client={client}
          card={card}
          exporter={exporter}
          ownerId={ownerId}
          unknownOutcomeRef={unknownOutcomeRef}
          onClose={() => setDeleting(false)}
          onDeleted={onDeleted}
        />
      ) : null}
    </section>
  );
}
