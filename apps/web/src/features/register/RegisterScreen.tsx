"use client";
import { formatDateLong, type RegisterGroup, type RegisterResponse } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { EmptyState, QueryBoundary, ToggleGroup } from "@/components/ui";
import { MatterLine } from "./MatterLine";
import { RegisterIndex } from "./RegisterIndex";
import { useRegister } from "./queries";
import styles from "./register.module.css";

type GroupBy = "client" | "category";

export interface RegisterScreenProps {
  /** Buttons beside the grouping toggle (the new-client and new-matter buttons come from their own cards). */
  actions?: ReactNode;
  /** The action inside the empty state, for an office or a category without an active matter. */
  emptyAction?: ReactNode;
}

/**
 * The matter register: the active matters of the office, by client or by legal category, with the taxonomy index. It is
 * drawn from the one answer of GET /register, in the order the API gave: the business date and the due counts are in it.
 */
export function RegisterScreen({ actions, emptyAction }: RegisterScreenProps = {}) {
  const t = useTranslations("register");
  const [groupBy, setGroupBy] = useState<GroupBy>("client");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const query = useRegister(groupBy, categoryId);

  return (
    <>
      <div className="ph">
        <div>
          {/* The line keeps its height until the answer arrives, so nothing below it jumps. */}
          <div className={`kicker ${styles.kicker}`}>
            {query.data ? (
              <>
                {formatDateLong(query.data.businessDate)}
                {" · "}
                <Link href="/today">
                  {t("kicker.steps", { today: query.data.dueCounts.today, late: query.data.dueCounts.overdue })}
                </Link>
              </>
            ) : null}
          </div>
          <h1>{t("title")}</h1>
        </div>
        <div className={styles.tools}>
          <ToggleGroup<GroupBy>
            label={t("groupBy.label")}
            value={groupBy}
            onChange={setGroupBy}
            options={[
              { value: "client", label: t("groupBy.client") },
              { value: "category", label: t("groupBy.category") },
            ]}
          />
          {actions}
        </div>
      </div>
      <QueryBoundary query={query}>
        {(data) => (
          <div className={styles.reg}>
            <RegisterIndex index={data.categoryIndex} total={data.totalActive} value={categoryId} onChange={setCategoryId} />
            <div>
              <RegisterBody data={data} filtered={categoryId !== null} emptyAction={emptyAction} />
            </div>
          </div>
        )}
      </QueryBoundary>
    </>
  );
}

interface RegisterBodyProps {
  data: RegisterResponse;
  filtered: boolean;
  emptyAction: ReactNode;
}

function RegisterBody({ data, filtered, emptyAction }: RegisterBodyProps) {
  const t = useTranslations("register");
  const byClient = data.groupBy === "client";
  return (
    <>
      {data.groups.length === 0 ? (
        <EmptyState action={emptyAction}>{filtered ? t("empty.category") : t("empty.all")}</EmptyState>
      ) : (
        data.groups.map((group) => <GroupBlock key={group.id} group={group} byClient={byClient} today={data.businessDate} />)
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

function GroupBlock({ group, byClient, today }: { group: RegisterGroup; byClient: boolean; today: string }) {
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
