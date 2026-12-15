"use client";
// Index (S-WEB-19), the access log, for administrators only. Anyone else gets the not-available state and the page sends
// no request; while the role is pending it sends none either. Read-only: a table, newest first, 100 rows per page with a
// control for the next one, filtered by client, person and date range. Each request is recorded by the API, so filters
// apply after a short pause (one request per settled choice, never per keystroke) and nothing is polled.
import type { AuditEntry } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useState } from "react";
import { Button, DateInput, EmptyState, ErrorState, Field, Select, Skeleton } from "@/components/ui";
import { useClientList } from "@/features/new-matter/queries";
import { useIsAdmin } from "../shell/useIsAdmin";
import { useUsersList } from "../users/queries";
import { filterQuery, useAuditLog, type AuditFilters } from "./queries";
import { auditTime, catalogueKey, metaParts, shortId } from "./rows";
import "./audit.css";

/** Pause between the last filter change and the request. */
export const AUDIT_FILTER_DELAY_MS = 350;

type Translator = ((key: string, values?: Record<string, string | number>) => string) & { has(key: string): boolean };

export function AuditScreen() {
  const admin = useIsAdmin();
  if (admin === true) return <AdminAudit />;
  if (admin === false) return <NotAvailable />;
  return <Skeleton />;
}

function NotAvailable() {
  const t = useTranslations("common");
  return (
    <section className="aud-none">
      <p className="kicker">{t("notFound.kicker")}</p>
      <h2>{t("notFound.title")}</h2>
      <p>{t("notFound.body")}</p>
    </section>
  );
}

function AdminAudit() {
  const t = useTranslations("settingsUsers.audit");
  const clients = useClientList();
  const users = useUsersList(true);
  const [chosen, setChosen] = useState<AuditFilters>({});
  const [applied, setApplied] = useState<AuditFilters>({});
  const [dateTexts, setDateTexts] = useState({ from: "", to: "" });
  const rangeWrong = Boolean(chosen.from && chosen.to && chosen.from > chosen.to);

  useEffect(() => {
    if (rangeWrong) return;
    const next = filterQuery(chosen);
    if (JSON.stringify(next) === JSON.stringify(filterQuery(applied))) return;
    const timer = setTimeout(() => setApplied(next), AUDIT_FILTER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [chosen, applied, rangeWrong]);

  const log = useAuditLog(applied, true);
  const entries = useMemo(() => log.data?.pages.flatMap((page) => page.entries) ?? [], [log.data]);

  function choose(change: Partial<AuditFilters>) {
    setChosen((current) => ({ ...current, ...change }));
  }

  function chooseDate(which: "from" | "to", iso: string | null, text: string) {
    setDateTexts((current) => ({ ...current, [which]: text }));
    if (iso) choose({ [which]: iso });
    else if (text.trim() === "") choose({ [which]: undefined });
  }

  const actors = (users.data?.users ?? []).slice().sort((a, b) => a.fullName.localeCompare(b.fullName, "el"));

  return (
    <section className="aud">
      <p className="serif aud-intro">{t("intro")}</p>
      <form
        className="aud-filters"
        role="search"
        aria-label={t("filters")}
        onSubmit={(event) => event.preventDefault()}
      >
        <Field label={t("client")}>
          <Select
            value={chosen.clientId ?? ""}
            onChange={(event) => choose({ clientId: event.target.value || undefined })}
          >
            <option value="">{t("allClients")}</option>
            {(clients.data?.clients ?? []).map((client) => (
              <option key={client.id} value={client.id}>
                {client.shortName ? `${client.name} (${client.shortName})` : client.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("actor")}>
          <Select
            value={chosen.actorId ?? ""}
            onChange={(event) => choose({ actorId: event.target.value || undefined })}
          >
            <option value="">{t("allActors")}</option>
            {actors.map((user) => (
              <option key={user.id} value={user.id}>
                {user.fullName}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("from")} hint={t("dateHint")}>
          <DateInput value={chosen.from ?? ""} onValueChange={(iso, text) => chooseDate("from", iso, text)} />
        </Field>
        <Field label={t("to")} {...(rangeWrong ? { error: t("rangeWrong") } : { hint: t("dateHint") })}>
          <DateInput value={chosen.to ?? ""} onValueChange={(iso, text) => chooseDate("to", iso, text)} />
        </Field>
      </form>
      {dateTexts.from || dateTexts.to || chosen.clientId || chosen.actorId ? (
        <Button
          variant="link"
          size="sm"
          onClick={() => {
            setChosen({});
            setDateTexts({ from: "", to: "" });
          }}
        >
          {t("clear")}
        </Button>
      ) : null}
      <AuditResults log={log} entries={entries} />
    </section>
  );
}

function AuditResults({ log, entries }: { log: ReturnType<typeof useAuditLog>; entries: AuditEntry[] }) {
  const t = useTranslations("settingsUsers.audit");
  if (log.isPending) return <Skeleton />;
  if (log.isError && entries.length === 0) {
    return <ErrorState error={log.error} onRetry={() => void log.refetch()} retrying={log.isFetching} />;
  }
  if (entries.length === 0) return <EmptyState>{t("empty")}</EmptyState>;
  return (
    <>
      <AuditTable entries={entries} />
      <p className="small muted" role="status">
        {t("shown", { count: entries.length })}
      </p>
      {log.isFetchNextPageError ? (
        <div className="aud-fail" role="alert">
          <p>{t("pageFailed")}</p>
          <Button size="sm" aria-busy={log.isFetchingNextPage || undefined} onClick={() => void log.fetchNextPage()}>
            {t("retryPage")}
          </Button>
        </div>
      ) : log.hasNextPage ? (
        <Button aria-busy={log.isFetchingNextPage || undefined} onClick={() => void log.fetchNextPage()}>
          {t("nextPage")}
        </Button>
      ) : null}
    </>
  );
}

function AuditTable({ entries }: { entries: AuditEntry[] }) {
  const t = useTranslations("settingsUsers.audit") as unknown as Translator;
  const captionId = useId();
  const word = (group: "actions" | "entities", value: string): string => {
    const key = catalogueKey(value);
    return key && t.has(`${group}.${key}`) ? t(`${group}.${key}`) : value;
  };
  return (
    // The wide table scrolls inside its own region, which takes the keyboard focus so it can be scrolled without a mouse.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className="tw aud-scroll" role="region" aria-labelledby={captionId} tabIndex={0}>
      <table className="ledger aud-table">
        <caption id={captionId}>{t("caption")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("col.time")}</th>
            <th scope="col">{t("col.actor")}</th>
            <th scope="col">{t("col.action")}</th>
            <th scope="col">{t("col.entity")}</th>
            <th scope="col">{t("col.meta")}</th>
            <th scope="col">{t("col.ip")}</th>
            <th scope="col">{t("col.request")}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id}>
              <td className="num aud-nowrap">
                <time dateTime={entry.at}>{auditTime(entry.at)}</time>
              </td>
              <td>{entry.actorPersonId === null ? t("system") : (entry.actorName ?? t("unknownActor"))}</td>
              <td>{word("actions", entry.action)}</td>
              <td>
                {word("entities", entry.entityType)}
                {entry.entityId ? (
                  <>
                    {" "}
                    <code className="aud-id" title={entry.entityId}>
                      {shortId(entry.entityId)}
                    </code>
                  </>
                ) : null}
              </td>
              <td>
                {metaParts(entry.meta).map((part) => (
                  <span key={part.kind === "fields" ? "fields" : part.key} className="aud-meta">
                    {part.kind === "fields"
                      ? t("metaFields", { names: part.names.join(", ") })
                      : part.kind === "count"
                        ? `${part.key}: ${part.value}`
                        : part.key}
                  </span>
                ))}
              </td>
              <td className="num">{entry.ip ?? ""}</td>
              <td>
                {entry.requestId ? (
                  <code className="aud-id" title={entry.requestId}>
                    {entry.requestId}
                  </code>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
