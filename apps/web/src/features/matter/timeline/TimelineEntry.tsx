"use client";
import type { TimelineEvent } from "@nomodesk/shared";
import { dayOfWeek, formatDateShort, formatMinutes, formatTime } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { WhoBadge } from "@/components/ui";
import { ExternalLink } from "../ExternalLink";
import { ClockIcon, LinkIcon } from "../icons";

export interface TimelineEntryProps {
  event: TimelineEvent;
}

/** One entry: date, weekday and time range on the left; kind, note, author, time and links on the right. */
export function TimelineEntry({ event }: TimelineEntryProps) {
  const t = useTranslations("timeline");
  const common = useTranslations("common");
  const external = event.authorKind === "external";
  const range =
    event.startTime && event.endTime
      ? t("timeRange", { from: formatTime(event.startTime), to: formatTime(event.endTime) })
      : null;
  const weekday = String(dayOfWeek(event.occurredOn)) as "0" | "1" | "2" | "3" | "4" | "5" | "6";
  return (
    <article className="mt-entry">
      <div className="mt-date">
        <time dateTime={event.occurredOn}>
          <b>{formatDateShort(event.occurredOn)}</b>
        </time>
        <span>{t(`weekday.${weekday}`)}</span>
        {range ? <span className="mt-range">{range}</span> : null}
      </div>
      <div className="mt-entrybody">
        <div className="mt-kind">{t(`kind.${event.kind}`)}</div>
        <p className="mt-txt">{event.note}</p>
        <div className="mt-meta">
          <WhoBadge initials={event.authorInitials} name={event.authorName} external={external} />
          <span className="mt-wrap">
            {event.authorName}
            {external ? ` · ${common("externalPerson")}` : ""}
          </span>
          {event.minutes > 0 ? (
            <span className="num mt-time">
              <ClockIcon />
              {t("minutesLine", {
                minutes: formatMinutes(event.minutes),
                billing: t(event.billable ? "billable" : "nonBillable"),
              })}
            </span>
          ) : null}
          {event.links.map((link) => (
            <ExternalLink key={link.id} href={link.url} className="mt-file">
              <LinkIcon />
              <span>{link.label ?? t("linkFallback")}</span>
            </ExternalLink>
          ))}
        </div>
      </div>
    </article>
  );
}
