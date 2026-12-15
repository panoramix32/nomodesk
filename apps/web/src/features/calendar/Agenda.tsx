"use client";
// The agenda of the selected day: its open steps as the same rows the Today screen uses (so +15' and +30' work here) and the entries
// dated that day. The heading and the summary sit in a live region, so choosing another day is announced.
import { formatDateLong, formatMinutes, type CalendarDay } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui";
import { StepRow } from "@/features/today/StepRow";

export interface AgendaProps {
  date: string;
  /** The day as the loaded range holds it; undefined while the range is not here. */
  day: CalendarDay | undefined;
  businessDate: string;
  /** True while the range is being read and nothing of it is on screen yet. */
  loading: boolean;
}

export function Agenda({ date, day, businessDate, loading }: AgendaProps) {
  const t = useTranslations("calendar.agenda");
  return (
    <section className="cal-agenda" aria-label={t("region")}>
      <div aria-live="polite" aria-atomic="true">
        <h2>{formatDateLong(date)}</h2>
        {day ? <p className="small muted cal-sum">{t("summary", { steps: day.steps.length, events: day.events.length })}</p> : null}
      </div>
      {day ? (
        <>
          {day.steps.length === 0 ? <p className="serif muted cal-none">{t("none")}</p> : null}
          {day.steps.map((step) => (
            <StepRow key={step.id} action={step} today={businessDate} showOwner showMatter />
          ))}
          {day.events.length > 0 ? (
            <>
              <h3 className="cal-logged">{t("logged")}</h3>
              <ul className="cal-events">
                {day.events.map((entry) => (
                  <li key={entry.id}>
                    <span className="serif cal-note">{entry.note}</span>
                    <span className="small muted">
                      <Link className="num" href={`/matters/${entry.matterId}`}>
                        {entry.matterCode}
                      </Link>
                      {" · "}
                      {entry.minutes > 0
                        ? t("entryMeta", { minutes: formatMinutes(entry.minutes), author: entry.authorName })
                        : t("noMinutes", { author: entry.authorName })}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      ) : loading ? (
        <Skeleton />
      ) : null}
    </section>
  );
}
