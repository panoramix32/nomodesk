"use client";
// The calendar screen: the month grid with the agenda of the selected day, and the week view. The state is the selected day and the
// view; the month on screen is the month of the selected day, so the arrow keys, PageUp/PageDown, the month buttons and
// "today" all move one thing. The business date comes from its own unaudited read (see queries.ts).
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, ErrorState, Skeleton, ToggleGroup } from "@/components/ui";
import { addMonths } from "@nomodesk/shared";
import { Agenda } from "./Agenda";
import { MonthGrid } from "./MonthGrid";
import { buildMonth, monthKey, monthKeyOf, viewFromParam, viewHref, weekRange, type CalendarView } from "./model";
import { useCalendarBusinessDate, useCalendarRange } from "./queries";
import { WeekList } from "./WeekList";
import "@/features/today/today.css";
import "./calendar.css";

function Chevron({ direction }: { direction: "left" | "right" }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d={direction === "left" ? "M10 3 5 8l5 5" : "M6 3l5 5-5 5"} fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

function CalendarContent({ businessDate }: { businessDate: string }) {
  const t = useTranslations("calendar");
  const [selected, setSelected] = useState(businessDate);
  // The view lives in the address (`?view=week`), so a reload and a shared link keep it. The toggle is the only writer and it
  // replaces the entry: Back leaves the calendar instead of stepping through views. The view is also held in state so the
  // press shows at once, before the router has settled; a later change of the address (Back after a link, Forward) is
  // followed. The selected day stays in state.
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const addressView = viewFromParam(search.get("view"));
  const [view, setViewState] = useState<CalendarView>(addressView);
  const [seenAddressView, setSeenAddressView] = useState(addressView);
  if (seenAddressView !== addressView) {
    // The address changed (Back, Forward, a link): the view follows it.
    setSeenAddressView(addressView);
    setViewState(addressView);
  }
  const setView = (next: CalendarView) => {
    setViewState(next);
    router.replace(viewHref(pathname, search, next), { scroll: false });
  };
  const focusPending = useRef(false);

  const monthId = monthKey(selected);
  const month = useMemo(() => buildMonth(`${monthId}-01`), [monthId]);
  const monthQuery = useCalendarRange({ from: month.from, to: month.to });
  const weekQuery = useCalendarRange(view === "week" ? weekRange(businessDate) : null);

  const days = useMemo(() => new Map((monthQuery.data?.days ?? []).map((day) => [day.date, day])), [monthQuery.data]);

  // A key moved the selection: once the grid shows the new day (perhaps of another month) focus goes to its button.
  useEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    document.querySelector<HTMLElement>(`.cal-grid button[data-date="${selected}"]`)?.focus();
  }, [selected, month]);

  const choose = (date: string, focus: boolean) => {
    focusPending.current = focus;
    setSelected(date);
  };

  const monthFailure =
    monthQuery.isError ? <ErrorState error={monthQuery.error} onRetry={() => void monthQuery.refetch()} retrying={monthQuery.isFetching} /> : null;
  const weekPart =
    weekQuery.isError ? (
      <ErrorState error={weekQuery.error} onRetry={() => void weekQuery.refetch()} retrying={weekQuery.isFetching} />
    ) : weekQuery.data ? (
      <WeekList data={weekQuery.data} businessDate={businessDate} />
    ) : (
      <Skeleton />
    );

  return (
    <div className="cal">
      <div className="ph">
        <div>
          <div className="kicker">{t("kicker")}</div>
          <h1>{t("title", { month: t(`months.${monthKeyOf(month.month)}`), year: month.year })}</h1>
        </div>
        <ToggleGroup
          label={t("view.label")}
          value={view}
          onChange={setView}
          options={[
            { value: "month", label: t("view.month") },
            { value: "week", label: t("view.week") },
          ]}
        />
      </div>
      <div className="cal-wrap">
        <div className="cal-side">
          <div className="cal-nav" role="group" aria-label={t("nav.label")}>
            <Button size="sm" aria-label={t("nav.previous")} onClick={() => choose(addMonths(selected, -1), false)}>
              <Chevron direction="left" />
            </Button>
            <Button size="sm" onClick={() => choose(businessDate, false)}>
              {t("nav.today")}
            </Button>
            <Button size="sm" aria-label={t("nav.next")} onClick={() => choose(addMonths(selected, 1), false)}>
              <Chevron direction="right" />
            </Button>
          </div>
          <MonthGrid
            model={month}
            selected={selected}
            businessDate={businessDate}
            days={days}
            busy={monthQuery.isFetching}
            onSelect={(date) => choose(date, true)}
            onMove={(date) => choose(date, true)}
          />
        </div>
        <div className="cal-main">
          {monthFailure}
          {view === "month" ? (
            <Agenda date={selected} day={days.get(selected)} businessDate={businessDate} loading={monthQuery.isPending} />
          ) : (
            weekPart
          )}
        </div>
      </div>
    </div>
  );
}

export function CalendarScreen() {
  const t = useTranslations("calendar");
  const query = useCalendarBusinessDate();
  if (query.data) return <CalendarContent businessDate={query.data.businessDate} />;
  return (
    <div className="cal">
      <div className="ph">
        <div>
          <div className="kicker">{t("kicker")}</div>
          <h1>{t("documentTitle")}</h1>
        </div>
      </div>
      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : (
        <Skeleton />
      )}
    </div>
  );
}
