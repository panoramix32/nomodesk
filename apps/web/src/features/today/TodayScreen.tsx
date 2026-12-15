"use client";
import type { TodayAction, TodayResponse } from "@nomodesk/shared";
import { formatDateLong, formatMinutes } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { QueryBoundary, SectionHead, ToggleGroup } from "@/components/ui";
import { useMe } from "@/lib/me";
import { FreshEntryContext } from "./fresh";
import { groupSteps, type GroupMode } from "./grouping";
import { LOGGED_PANEL_ID, LoggedPanel } from "./LoggedPanel";
import { useToday, type TodayScope } from "./queries";
import { LogBar, TodayLogProvider, useTodayLogState } from "./log/TodayLog";
import { PenButton } from "./log/PenButton";
import { StepRow } from "./StepRow";
import "./today.css";

interface SectionProps {
  title: string;
  late?: boolean;
  actions: readonly TodayAction[];
  empty: string;
  /** Flat sections never show group headings (the next four days are always a plain list). */
  mode: GroupMode;
  myPersonId: string | undefined;
  today: string;
}

function Section({ title, late = false, actions, empty, mode, myPersonId, today }: SectionProps) {
  const groups = useMemo(() => groupSteps(actions, mode, myPersonId), [actions, mode, myPersonId]);
  return (
    <>
      <SectionHead count={actions.length} late={late}>
        {title}
      </SectionHead>
      {groups.length === 0 ? <p className="td-empty">{empty}</p> : null}
      {groups.map((group) => (
        <div key={group.key} className="td-group">
          {group.head?.type === "owner" ? (
            <h3 className="td-subh">{group.head.name}</h3>
          ) : group.head?.type === "matter" ? (
            <h3 className="td-subh">
              <Link href={`/clients/${group.head.clientId}`}>
                {group.head.clientShortName ?? group.head.clientName}
              </Link>{" "}
              <Link className="num small" href={`/matters/${group.head.matterId}`}>
                {group.head.code}
              </Link>
            </h3>
          ) : null}
          {group.actions.map((action) => (
            <StepRow
              key={action.id}
              action={action}
              today={today}
              showOwner={mode !== "owner"}
              showMatter={mode !== "matter"}
              extraActions={<PenButton action={action} />}
            />
          ))}
        </div>
      ))}
    </>
  );
}

function TodayContent({
  data,
  scope,
  onScope,
  mode,
  onMode,
  freshEventId,
}: {
  data: TodayResponse;
  scope: TodayScope;
  onScope: (scope: TodayScope) => void;
  mode: GroupMode;
  onMode: (mode: GroupMode) => void;
  freshEventId: string | null;
}) {
  const t = useTranslations("today");
  const me = useMe();
  const myPersonId = me.data?.person.id;
  // The answer decides what the page says: while another scope is loading the previous rows stay, with their own scope.
  const answered = data.scope;

  return (
    <div className="td">
      <div className="ph">
        <div>
          <div className="kicker">{t("kicker")}</div>
          <h1>{t("title", { date: formatDateLong(data.date) })}</h1>
          <p className="muted serif td-sum">
            {t("summary", {
              overdue: data.overdue.length,
              today: data.today.length,
              upcoming: data.upcoming.length,
              who: t(answered === "me" ? "who.me" : "who.office"),
            })}
          </p>
        </div>
        <a className="btn btn-link btn-sm td-jump" href={`#${LOGGED_PANEL_ID}`}>
          {t("log.jump", { minutes: formatMinutes(data.logged.myMinutes) })}
        </a>
      </div>
      <LogBar date={data.date} />
      <div className="td-grid">
        <section aria-label={t("stepsRegion")}>
          <div className="td-bar">
            <ToggleGroup
              label={t("scope.label")}
              value={scope}
              onChange={onScope}
              options={[
                { value: "office", label: t("scope.office") },
                { value: "me", label: t("scope.me") },
              ]}
            />
            <ToggleGroup
              label={t("group.label")}
              value={mode}
              onChange={onMode}
              options={[
                { value: "owner", label: t("group.owner") },
                { value: "matter", label: t("group.matter") },
                { value: "list", label: t("group.list") },
              ]}
            />
          </div>
          <Section
            title={t("sections.overdue")}
            late
            actions={data.overdue}
            empty={t(answered === "me" ? "empty.overdueMe" : "empty.overdueOffice")}
            mode={mode}
            myPersonId={myPersonId}
            today={data.date}
          />
          <Section
            title={t("sections.today")}
            actions={data.today}
            empty={t("empty.today")}
            mode={mode}
            myPersonId={myPersonId}
            today={data.date}
          />
          <Section
            title={t("sections.upcoming")}
            actions={data.upcoming}
            empty={t("empty.upcoming")}
            mode="list"
            myPersonId={myPersonId}
            today={data.date}
          />
        </section>
        <LoggedPanel logged={data.logged} scope={answered} freshEventId={freshEventId} />
      </div>
    </div>
  );
}

/**
 * The Today screen: the first screen after sign-in. Steps by owner, matter or as a list, one-click time, writing an entry
 * (the bar and the pen buttons), and what was logged today. `openLog` opens the matter picker (`/today?log=1`).
 */
export function TodayScreen({ openLog = false }: { openLog?: boolean }) {
  const [scope, setScope] = useState<TodayScope>("office");
  const [mode, setMode] = useState<GroupMode>("owner");
  const [freshEventId, setFreshEventId] = useState<string | null>(null);
  const query = useToday(scope);
  const fresh = useMemo(() => ({ freshEventId, markFresh: setFreshEventId }), [freshEventId]);
  // The writing state sits here, not in the content: switching scope keeps an open form (and what is typed in it).
  const log = useTodayLogState(openLog);

  return (
    <FreshEntryContext.Provider value={fresh}>
      <TodayLogProvider value={log}>
        <div aria-busy={query.isPlaceholderData}>
          <QueryBoundary query={query}>
            {(data) => (
              <TodayContent
                data={data}
                scope={scope}
                onScope={setScope}
                mode={mode}
                onMode={setMode}
                freshEventId={freshEventId}
              />
            )}
          </QueryBoundary>
        </div>
      </TodayLogProvider>
    </FreshEntryContext.Provider>
  );
}
