"use client";
import { formatDate } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useParams } from "next/navigation";
import { Fragment, useCallback, useMemo, useState } from "react";
import { Button, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import type { UseInfiniteQueryResult } from "@tanstack/react-query";
import { flattenTimeline, useBusinessDate, useMatterPage, type TimelinePages } from "../queries";
import { groupByYear } from "./grouping";
import { ComposerBar } from "./ComposerBar";
import { TimelineEntry } from "./TimelineEntry";

export interface MatterTimelineProps {
  /** The timeline read (`useTimeline`), started by the screen together with the matter page so both appear at once. */
  query: UseInfiniteQueryResult<TimelinePages>;
  /** The day the matter was opened: closes the list once every page is loaded. */
  openedOn: string;
}

/**
 * The spine of the page: entries newest first, year separators as headings, the "older entries" button for the next cursor
 * page. New entries are added above the button, so the viewport does not jump; the button goes away with the last page.
 */
export function MatterTimeline({ query, openedOn }: MatterTimelineProps) {
  const t = useTranslations("timeline");
  const common = useTranslations("common");
  const composer = useTranslations("composer");
  const params = useParams<{ matterId?: string; id?: string }>();
  const matterId = params.matterId ?? params.id ?? "";
  const archived = useMatterPage(matterId).data?.matter.status === "archived";
  const businessDate = useBusinessDate().date;
  // The entry written last is marked apart until the page is left.
  const [freshId, setFreshId] = useState<string | null>(null);
  const onDeleted = useCallback(() => {
    // Focus waits for the dialog to hand it back first, then goes to the bar (the deleted entry is gone).
    setTimeout(() => document.querySelector<HTMLElement>(".cbar")?.focus(), 0);
  }, []);
  const events = useMemo(() => flattenTimeline(query.data), [query.data]);
  const groups = useMemo(() => groupByYear(events), [events]);

  let body;
  if (query.isPending) {
    body = <Skeleton />;
  } else if (query.isError && !query.data) {
    body = <ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />;
  } else if (events.length === 0) {
    body = <EmptyState>{t("empty")}</EmptyState>;
  } else {
    body = (
      <>
        {groups.map((group, index) => (
          <Fragment key={group.year}>
            {index > 0 ? <h3 className="mt-year">{group.year}</h3> : null}
            <ol className="mt-entries">
              {group.events.map((event) => (
                <li
                  key={event.id}
                  className={event.id === freshId ? "mt-fresh" : undefined}
                  data-fresh={event.id === freshId ? "true" : undefined}
                >
                  <TimelineEntry event={event} onDeleted={onDeleted} />
                </li>
              ))}
            </ol>
          </Fragment>
        ))}
        {query.isFetchNextPageError ? (
          <div role="alert" className="mt-fail">
            <span>{t("loadMoreFailed")}</span>
            <Button variant="link" size="sm" onClick={() => void query.fetchNextPage()}>
              {common("retry")}
            </Button>
          </div>
        ) : null}
        {query.hasNextPage ? (
          <div className="mt-more">
            {/* aria-disabled keeps keyboard focus on the button while the page loads */}
            <Button
              aria-disabled={query.isFetchingNextPage}
              onClick={() => {
                if (!query.isFetchingNextPage) void query.fetchNextPage();
              }}
            >
              {query.isFetchingNextPage ? t("loadingMore") : t("loadMore")}
            </Button>
          </div>
        ) : (
          <p className="small muted mt-opened">{t("opened", { date: formatDate(openedOn) })}</p>
        )}
      </>
    );
  }

  return (
    <section className="mt-spine" aria-labelledby="mt-timeline-title">
      <h2 id="mt-timeline-title">{t("title")}</h2>
      {matterId === "" ? null : archived ? (
        <p className="small muted mt-archived">{composer("bar.archived")}</p>
      ) : (
        <ComposerBar matterId={matterId} businessDate={businessDate} onSaved={(event) => setFreshId(event.id)} />
      )}
      {body}
    </section>
  );
}
