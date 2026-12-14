"use client";
import { formatDateLong, type RegisterGroup, type RegisterResponse } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { EmptyState, QueryBoundary, ToggleGroup } from "@/components/ui";
import { BusinessDateNotice } from "./BusinessDateNotice";
import { MatterLine } from "./MatterLine";
import { RegisterIndex } from "./RegisterIndex";
import { useBusinessDate, useOfficeToday, useRegister } from "./queries";
import styles from "./register.module.css";

type GroupBy = "client" | "category";

/** The matter register: the active matters of the office, by client or by legal category, with the taxonomy index. */
export function RegisterScreen() {
  const t = useTranslations("register");
  const [groupBy, setGroupBy] = useState<GroupBy>("client");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const query = useRegister(groupBy, categoryId);
  const today = useBusinessDate();
  const office = useOfficeToday();

  return (
    <>
      <div className="ph">
        <div>
          {/* The line keeps its height while the business date is unknown, so nothing below it jumps. */}
          <div className={`kicker ${styles.kicker}`}>
            {office.data ? (
              <>
                {formatDateLong(office.data.date)}
                {" · "}
                <Link href="/today">
                  {t("kicker.steps", { today: office.data.today.length, late: office.data.overdue.length })}
                </Link>
              </>
            ) : null}
          </div>
          <h1>{t("title")}</h1>
        </div>
        <ToggleGroup<GroupBy>
          label={t("groupBy.label")}
          value={groupBy}
          onChange={setGroupBy}
          options={[
            { value: "client", label: t("groupBy.client") },
            { value: "category", label: t("groupBy.category") },
          ]}
        />
      </div>
      <BusinessDateNotice />
      <QueryBoundary query={query}>
        {(data) => (
          <div className={styles.reg}>
            <RegisterIndex index={data.categoryIndex} total={data.totalActive} value={categoryId} onChange={setCategoryId} />
            <div>
              <RegisterBody data={data} today={today} filtered={categoryId !== null} />
            </div>
          </div>
        )}
      </QueryBoundary>
    </>
  );
}

function RegisterBody({ data, today, filtered }: { data: RegisterResponse; today: string | undefined; filtered: boolean }) {
  const t = useTranslations("register");
  const byClient = data.groupBy === "client";
  return (
    <>
      {data.groups.length === 0 ? (
        <EmptyState>{filtered ? t("empty.category") : t("empty.all")}</EmptyState>
      ) : (
        data.groups.map((group) => <GroupBlock key={group.id} group={group} byClient={byClient} today={today} />)
      )}
      {byClient && !filtered && data.clientsWithoutActiveMatter.length > 0 ? (
        <p className={styles.closing}>
          {t("withoutActive")}:{" "}
          {data.clientsWithoutActiveMatter.map((client, position) => (
            <span key={client.id}>
              {position > 0 ? ", " : null}
              <Link href={`/clients/${client.id}`}>{client.name}</Link>
            </span>
          ))}
        </p>
      ) : null}
    </>
  );
}

function GroupBlock({ group, byClient, today }: { group: RegisterGroup; byClient: boolean; today: string | undefined }) {
  const t = useTranslations("register");
  return (
    <section className={styles.cblock}>
      <div className={styles.cblockHead}>
        <h2>
          {byClient ? <Link href={`/clients/${group.id}`}>{group.name}</Link> : t("group.category", { name: group.name })}
        </h2>
        {group.subtitle ? <span className="small muted">{group.subtitle}</span> : null}
      </div>
      {group.matters.map((line) => (
        <MatterLine key={line.id} line={line} today={today} showClient={!byClient} />
      ))}
      {byClient && group.archivedCount > 0 ? (
        <div className={styles.arch}>
          {t("archived", { count: group.archivedCount })} · <Link href={`/clients/${group.id}`}>{t("clientCard")}</Link>
        </div>
      ) : null}
    </section>
  );
}
