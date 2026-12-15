"use client";
import type { TodayResponse } from "@nomodesk/shared";
import { formatMinutes, formatTime } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { cx } from "@/components/ui";
import { EntryUploads } from "@/features/composer/EntryUploads";

export const LOGGED_PANEL_ID = "logged-today";

/** The "logged today" panel: the entries dated today (newest first) with the two totals. */
export function LoggedPanel({
  logged,
  scope,
  freshEventId,
}: {
  logged: TodayResponse["logged"];
  scope: TodayResponse["scope"];
  freshEventId: string | null;
}) {
  const t = useTranslations("today.log");
  return (
    <aside className="td-log" id={LOGGED_PANEL_ID} aria-labelledby={`${LOGGED_PANEL_ID}-h`} tabIndex={-1}>
      <h2 id={`${LOGGED_PANEL_ID}-h`}>{t("title")}</h2>
      <div className="td-totals small muted">
        {t("me")} <b className="num">{formatMinutes(logged.myMinutes)}</b>
        {scope === "office" ? (
          <>
            {" · "}
            {t("office")} <b className="num">{formatMinutes(logged.officeMinutes)}</b>
          </>
        ) : null}
      </div>
      <ul className="td-entries">
        {logged.events.length ? (
          logged.events.map((entry) => (
            <li
              key={entry.id}
              className={cx(entry.id === freshEventId && "td-fresh")}
              data-fresh={entry.id === freshEventId ? "true" : undefined}
              data-testid={`log-${entry.id}`}
            >
              <span className="td-tm">
                {entry.startTime && entry.endTime
                  ? t("timeRange", { from: formatTime(entry.startTime), to: formatTime(entry.endTime) })
                  : t("noTime")}
                <br />
                {t("entryMeta", { minutes: formatMinutes(entry.minutes), initials: entry.authorInitials })}
              </span>
              <div>
                <Link className="num small" href={`/matters/${entry.matterId}`}>
                  {entry.matterCode}
                </Link>{" "}
                <span className="serif">{entry.note}</span>
                <EntryUploads eventId={entry.id} />
              </div>
            </li>
          ))
        ) : (
          <li className="td-none">
            <span />
            <span className="muted serif">{t("empty")}</span>
          </li>
        )}
      </ul>
      <p className="small muted td-note">{t("note")}</p>
    </aside>
  );
}
