"use client";
import { dropboxUrl, type Client } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import styles from "./client.module.css";

const DASH = "—";

/** The margin of the card: contact details and the Dropbox link. A missing detail is a dash, never "null". */
export function ClientMargin({ client }: { client: Client }) {
  const t = useTranslations("client");
  const show = (value: string | null) => (value && value.trim() !== "" ? value : DASH);
  return (
    <div className={styles.margin}>
      <section aria-labelledby="client-details">
        <h3 id="client-details">{t("details.title")}</h3>
        <dl>
          <dt>{t("details.contact")}</dt>
          <dd>{show(client.contactName)}</dd>
          <dt>{t("details.phone")}</dt>
          <dd className="num">{show(client.phone)}</dd>
          <dt>{t("details.email")}</dt>
          <dd className={styles.wrapAny}>{show(client.email)}</dd>
          <dt>{t("details.taxId")}</dt>
          <dd className="num">{show(client.taxId)}</dd>
        </dl>
      </section>
      <section aria-labelledby="client-documents">
        <h3 id="client-documents">{t("documents.title")}</h3>
        {client.dropboxRef && client.dropboxRef.trim() !== "" ? (
          <a href={dropboxUrl(client.dropboxRef)} target="_blank" rel="noopener noreferrer" className={styles.wrapAny}>
            {t("documents.dropbox")} <span className="sr-only">{t("documents.newTab")}</span>
          </a>
        ) : (
          <p>{DASH}</p>
        )}
      </section>
    </div>
  );
}
