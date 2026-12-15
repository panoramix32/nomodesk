"use client";
// The month grid: one button per day, Monday to Sunday, a roving tabindex (the selected day is the one tab stop) and the
// arrow keys of the selected design. Counts and deadline marks are in each day's accessible name and drawn as shapes (a
// step is a round dot, a deadline a square one), so colour is never the only cue.
import { formatDateLong, type CalendarDay } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useId, type KeyboardEvent } from "react";
import { cx } from "@/components/ui";
import { monthKey, monthKeyOf, moveSelection, WEEKDAY_KEYS, type MonthModel } from "./model";

/** Dots drawn in a cell; more steps show "+n" next to them instead of a longer row. */
const MAX_DOTS = 5;

export interface MonthGridProps {
  model: MonthModel;
  selected: string;
  businessDate: string;
  /** The days of the loaded range; a day missing from it is not known yet. */
  days: ReadonlyMap<string, CalendarDay>;
  busy: boolean;
  onSelect: (date: string) => void;
  /** A key moved the selection: the screen moves focus to the new day once the grid shows it. */
  onMove: (date: string) => void;
}

export function MonthGrid({ model, selected, businessDate, days, busy, onSelect, onMove }: MonthGridProps) {
  const t = useTranslations("calendar");
  const hintId = useId();
  const current = monthKey(selected);

  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const target = moveSelection(event.key, selected);
    if (!target) return;
    event.preventDefault();
    onMove(target);
  };

  return (
    <div className="cal-gridwrap">
      <table
        className="cal-grid"
        role="grid"
        aria-label={t("grid.label", { month: t(`months.${monthKeyOf(model.month)}`), year: model.year })}
        aria-describedby={hintId}
        aria-busy={busy}
        onKeyDown={onKeyDown}
      >
        <thead>
          <tr>
            {WEEKDAY_KEYS.map((key) => (
              <th key={key} scope="col">
                {t(`weekdaysShort.${key}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {model.weeks.map((week) => (
            <tr key={week[0]}>
              {week.map((date) => {
                const day = days.get(date);
                const deadlines = day ? day.steps.filter((step) => step.isDeadline).length : 0;
                const isToday = date === businessDate;
                const isSelected = date === selected;
                const label = day
                  ? t("grid.dayLabel", { date: formatDateLong(date), steps: day.steps.length, deadlines, today: String(isToday) })
                  : t("grid.dayLabelPending", { date: formatDateLong(date), today: String(isToday) });
                const dots = day ? [...day.steps].sort((a, b) => Number(b.isDeadline) - Number(a.isDeadline)).slice(0, MAX_DOTS) : [];
                return (
                  <td key={date} className={cx(monthKey(date) !== current && "cal-out", isToday && "cal-today", isSelected && "cal-sel")}>
                    <button
                      type="button"
                      data-date={date}
                      tabIndex={isSelected ? 0 : -1}
                      aria-label={label}
                      aria-pressed={isSelected}
                      aria-current={isToday ? "date" : undefined}
                      onClick={() => onSelect(date)}
                    >
                      <span className="cal-num">{Number(date.slice(8, 10))}</span>
                      <span className="cal-dots" aria-hidden="true">
                        {dots.map((step) => (
                          <i key={step.id} className={step.isDeadline ? "cal-dl" : undefined} />
                        ))}
                        {day && day.steps.length > MAX_DOTS ? (
                          <span className="cal-more">{t("grid.more", { count: day.steps.length - MAX_DOTS })}</span>
                        ) : null}
                      </span>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="cal-hint small muted" id={hintId}>
        <span className="cal-key cal-key-dl" aria-hidden="true" /> {t("grid.legendDeadline")}{" "}
        <span className="cal-key" aria-hidden="true" /> {t("grid.legendStep")} · {t("grid.hint")}
      </p>
    </div>
  );
}
