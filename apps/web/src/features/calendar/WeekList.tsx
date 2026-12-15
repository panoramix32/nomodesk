"use client";
// The week view: seven rows, one per day from the business date, each with that day's open steps. A deadline carries the
// word, its matter code is a link.
import { formatDateShort, type CalendarResponse } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { cx } from "@/components/ui";
import { weekdayKeyOf } from "./model";

export function WeekList({ data, businessDate }: { data: CalendarResponse; businessDate: string }) {
  const t = useTranslations("calendar.week");
  const tc = useTranslations("calendar");
  const first = data.days[0]?.date ?? businessDate;
  const last = data.days.at(-1)?.date ?? businessDate;
  return (
    <section aria-label={t("region")} className="cal-week">
      <h2>{t("title", { from: formatDateShort(first), to: formatDateShort(last) })}</h2>
      <ol>
        {data.days.map((day) => (
          <li key={day.date} className={cx("cal-wk-row", day.date === businessDate && "cal-wk-today")}>
            <div className="cal-wk-day">{t("rowLabel", { weekday: tc(`weekdaysRow.${weekdayKeyOf(day.date)}`), date: formatDateShort(day.date) })}</div>
            <div className="cal-wk-steps">
              {day.steps.length === 0 ? (
                <>
                  <span aria-hidden="true" className="muted small">
                    {t("none")}
                  </span>
                  <span className="sr-only">{t("noneLabel")}</span>
                </>
              ) : (
                day.steps.map((step) => (
                  <div key={step.id} className="cal-wk-step">
                    {step.isDeadline ? <b className="cal-dl-text">{t("deadline")} · </b> : null}
                    <span>{step.title}</span>
                    <span className="small muted">
                      {" · "}
                      <Link className="num" href={`/matters/${step.matterId}`}>
                        {step.matterCode}
                      </Link>
                      {" · "}
                      {step.ownerInitials}
                    </span>
                  </div>
                ))
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
