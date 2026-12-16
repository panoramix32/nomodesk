"use client";
// Index (S-WEB-19), the access log, for administrators only. Anyone else gets the not-available state and the page sends
// no request; while the role is pending it sends none either. Read-only: a table, newest first, 100 rows per page with a
// control for the next one, filtered by client, person and date range. Each request is recorded by the API, so one
// deliberate request per search: apply, clear, refresh, opening the page, or choosing a client (which the
// acceptance criterion asks to filter at once, after a short settle). Never per keystroke, on focus or by polling; the
// time of the answer is shown, and no older answer is ever shown as current.
import { isApiError } from "@nomodesk/api-client";
import { formatTime, type AuditEntry } from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Button, DateInput, EmptyState, ErrorState, Field, Select, Skeleton } from "@/components/ui";
import { useClientList } from "@/features/new-matter/queries";
import { useIsAdmin } from "../shell/useIsAdmin";
import { ME_QUERY_KEY } from "@/lib/me";
import { useUsersList } from "../users/queries";
import { filterQuery, sameFilters, useAuditLog, type AuditFilters } from "./queries";
import { auditTime, catalogueKey, metaKey, metaParts } from "./rows";
import "./audit.css";

/** Settle time after a client is chosen before that choice searches (a keyboard pass over the options is one choice). */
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
  const queryClient = useQueryClient();
  const clients = useClientList();
  const users = useUsersList(true);
  const [chosen, setChosen] = useState<AuditFilters>({});
  const [applied, setApplied] = useState<{ filters: AuditFilters; search: number }>({ filters: {}, search: 0 });
  const [dateTexts, setDateTexts] = useState({ from: "", to: "" });
  const [clientPicked, setClientPicked] = useState(0);
  const rangeWrong = Boolean(chosen.from && chosen.to && chosen.from > chosen.to);
  const log = useAuditLog(applied.filters, applied.search);
  const entries = useMemo(() => log.data?.pages.flatMap((page) => page.entries) ?? [], [log.data]);

  /** One search: the chosen filters, asked of the API now (a new key, never an older answer). */
  const search = useCallback(
    (filters: AuditFilters) => setApplied((current) => ({ filters: filterQuery(filters), search: current.search + 1 })),
    [],
  );

  // Choosing a client searches by itself after a short settle (a keyboard pass over the options is one choice), with
  // whatever else is chosen; the other filters wait for the apply button.
  useEffect(() => {
    if (clientPicked === 0 || rangeWrong) return;
    const timer = setTimeout(() => search(chosen), AUDIT_FILTER_DELAY_MS);
    return () => clearTimeout(timer);
    // Only a new client choice starts the timer; later edits of other fields wait for the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientPicked]);

  // A refusal means the role changed under the open page: read it again, so the page turns into the not-found state.
  useEffect(() => {
    if (isApiError(log.error) && log.error.status === 403)
      void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
  }, [log.error, queryClient]);

  function choose(change: Partial<AuditFilters>) {
    setChosen((current) => ({ ...current, ...change }));
  }

  function chooseDate(which: "from" | "to", iso: string | null, text: string) {
    setDateTexts((current) => ({ ...current, [which]: text }));
    if (iso) choose({ [which]: iso });
    else if (text.trim() === "") choose({ [which]: undefined });
  }

  function apply() {
    if (rangeWrong) return;
    setClientPicked(0);
    search(chosen);
  }

  function clear() {
    setChosen({});
    setDateTexts({ from: "", to: "" });
    setClientPicked(0);
    search({});
  }

  const actors = (users.data?.users ?? []).slice().sort((a, b) => a.fullName.localeCompare(b.fullName, "el"));
  const changed = !sameFilters(chosen, applied.filters);

  return (
    <section className="aud">
      <p className="serif aud-intro">{t("intro")}</p>
      <form
        className="aud-filters"
        role="search"
        aria-label={t("filters")}
        onSubmit={(event) => {
          event.preventDefault();
          apply();
        }}
      >
        <Field label={t("client")} hint={t("clientHint")}>
          <Select
            value={chosen.clientId ?? ""}
            onChange={(event) => {
              choose({ clientId: event.target.value || undefined });
              setClientPicked((n) => n + 1);
            }}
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
        <div className="aud-buttons">
          <Button type="submit" aria-busy={(log.isFetching && !log.isFetchingNextPage) || undefined}>
            {t("apply")}
          </Button>
          {dateTexts.from ||
          dateTexts.to ||
          chosen.clientId ||
          chosen.actorId ||
          Object.keys(applied.filters).length > 0 ? (
            <Button onClick={clear}>{t("clear")}</Button>
          ) : null}
        </div>
      </form>
      {changed ? <p className="small muted">{t("notApplied")}</p> : null}
      <div className="aud-fresh">
        <p className="small" role="status">
          {log.isSuccess ? t("updated", { time: formatTime(new Date(log.dataUpdatedAt).toISOString()) }) : ""}
        </p>
        <Button size="sm" variant="link" disabled={log.isFetching} onClick={() => search(applied.filters)}>
          {t("refresh")}
        </Button>
      </div>
      <AuditResults
        log={log}
        entries={entries}
        clients={clients.data?.clients ?? []}
        onRetry={() => search(applied.filters)}
      />
    </section>
  );
}

function AuditResults({
  log,
  entries,
  clients,
  onRetry,
}: {
  log: ReturnType<typeof useAuditLog>;
  entries: AuditEntry[];
  clients: { id: string; name: string; shortName?: string | null }[];
  onRetry: () => void;
}) {
  const t = useTranslations("settingsUsers.audit");
  if (log.isPending) return <Skeleton />;
  if (log.isError && entries.length === 0) {
    return <ErrorState error={log.error} onRetry={onRetry} retrying={log.isFetching} />;
  }
  if (entries.length === 0) return <EmptyState>{t("empty")}</EmptyState>;
  return (
    <>
      <AuditTable entries={entries} clients={clients} />
      <p className="small muted">{t("shown", { count: entries.length })}</p>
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

function AuditTable({
  entries,
  clients,
}: {
  entries: AuditEntry[];
  clients: { id: string; name: string; shortName?: string | null }[];
}) {
  const t = useTranslations("settingsUsers.audit") as unknown as Translator;
  const captionId = useId();
  const word = (group: "actions" | "entities", value: string): string => {
    const key = catalogueKey(value);
    return key && t.has(`${group}.${key}`) ? t(`${group}.${key}`) : value;
  };
  const clientNames = new Map(clients.map((client) => [client.id, client.shortName ?? client.name]));
  /** A count as a Greek phrase from the catalogue; a key without a catalogue entry keeps its own name. */
  const count = (key: string, value: number): string => {
    const safe = metaKey(key);
    return safe && t.has(`metaCount.${safe}`) ? t(`metaCount.${safe}`, { n: value }) : `${key}: ${value}`;
  };
  const fieldNames = (names: string[]): string =>
    names
      .map((name) => {
        const safe = metaKey(name);
        return safe && t.has(`metaField.${safe}`) ? t(`metaField.${safe}`) : name;
      })
      .join(", ");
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
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => {
            const clientName = entry.clientId ? clientNames.get(entry.clientId) : undefined;
            return (
              <tr key={entry.id}>
                <td className="num aud-nowrap">
                  <time dateTime={entry.at}>{auditTime(entry.at)}</time>
                </td>
                <td>{entry.actorPersonId === null ? t("system") : (entry.actorName ?? t("unknownActor"))}</td>
                <td>{word("actions", entry.action)}</td>
                <td>
                  <span>{word("entities", entry.entityType)}</span>
                  {clientName && entry.clientId ? (
                    <span className="aud-sub">
                      <Link href={`/clients/${entry.clientId}`}>{clientName}</Link>
                    </span>
                  ) : null}
                  {entry.entityId || entry.requestId ? (
                    <details className="aud-details">
                      <summary>{t("details")}</summary>
                      <dl>
                        {entry.entityId ? (
                          <>
                            <dt>{t("entityId")}</dt>
                            <dd>
                              <code className="aud-id">{entry.entityId}</code>
                            </dd>
                          </>
                        ) : null}
                        {entry.requestId ? (
                          <>
                            <dt>{t("requestId")}</dt>
                            <dd>
                              <code className="aud-id">{entry.requestId}</code>
                            </dd>
                          </>
                        ) : null}
                      </dl>
                    </details>
                  ) : null}
                </td>
                <td>
                  {metaParts(entry.meta).map((part) => (
                    <span key={part.kind === "fields" ? "fields" : part.key} className="aud-meta">
                      {part.kind === "fields"
                        ? t("metaFields", { names: fieldNames(part.names) })
                        : part.kind === "count"
                          ? count(part.key, part.value)
                          : part.key}
                    </span>
                  ))}
                </td>
                <td className="num">{entry.ip ?? ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
