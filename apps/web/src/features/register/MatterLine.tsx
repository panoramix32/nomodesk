"use client";
import { formatDateShort, type RegisterLine } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { WhoBadge } from "@/components/ui";
import { DueText } from "./DueText";
import styles from "./register.module.css";

export interface MatterLineProps {
  line: RegisterLine;
  /** The business date from the API; undefined while it is unknown (no date-relative wording then). */
  today: string | undefined;
  /** Category grouping: the client name goes above the title. */
  showClient: boolean;
}

/** One active matter: code and category, title, then the last entry and the next step. The whole line is the link. */
export function MatterLine({ line, today, showClient }: MatterLineProps) {
  const t = useTranslations("register.line");
  const next = line.nextStep;
  return (
    <Link className={styles.mline} href={`/matters/${line.id}`}>
      <div>
        <div className={styles.code}>{line.code}</div>
        <span className={styles.cat}>{line.categoryName}</span>
      </div>
      <div>
        {showClient ? <div className={styles.client}>{line.clientName}</div> : null}
        <div className={styles.ttl}>{line.title}</div>
      </div>
      <div>
        <div className={styles.ln}>
          <b>{t("last")}</b> {line.lastEventOn ? formatDateShort(line.lastEventOn) : "—"}
        </div>
        {next ? (
          <div className={styles.ln}>
            <b>{t("next")}</b> <DueText dueOn={next.dueOn} today={today} /> · {next.title} ·{" "}
            <WhoBadge initials={next.ownerInitials} name={next.ownerName} />
          </div>
        ) : (
          <div className={styles.ln}>
            <b>{t("next")}</b> {t("noNext")}
          </div>
        )}
      </div>
    </Link>
  );
}
