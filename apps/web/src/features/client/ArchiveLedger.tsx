"use client";
import { formatDate, type ClientMatterSummary } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { EmptyState, Ledger } from "@/components/ui";
import styles from "./client.module.css";

/** Archived matters, newest closing first, as a ruled table (it scrolls inside its own wrapper on small screens). */
export function ArchiveLedger({ matters }: { matters: ClientMatterSummary[] }) {
  const t = useTranslations("client.archive");
  if (matters.length === 0) return <EmptyState>{t("empty")}</EmptyState>;
  return (
    <Ledger
      caption={t("caption")}
      head={
        <tr>
          <th scope="col">{t("matter")}</th>
          <th scope="col">{t("subject")}</th>
          <th scope="col" className={styles.hideSm}>
            {t("category")}
          </th>
          <th scope="col">{t("closed")}</th>
        </tr>
      }
    >
      {matters.map((matter) => (
        <tr key={matter.id}>
          <td className="num">
            <Link href={`/matters/${matter.id}`}>{matter.code}</Link>
          </td>
          <td className="serif">{matter.title}</td>
          <td className={styles.hideSm}>
            <span className={styles.cat}>{matter.categoryName}</span>
          </td>
          <td className="num">{matter.closedOn ? formatDate(matter.closedOn) : "—"}</td>
        </tr>
      ))}
    </Ledger>
  );
}
