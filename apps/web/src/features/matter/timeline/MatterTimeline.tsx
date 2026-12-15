"use client";
import { formatDate } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Button, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { draftsOf, editDraftKey } from "@/features/composer/drafts";
import { useMe } from "@/lib/me";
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
  const composer = useTranslations("composer");
  const common = useTranslations("common");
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
  // Changes to an entry that is no longer in the timeline are dropped (with a line), so they do not ask on every reload.
  const queryClient = useQueryClient();
  const person = useMe().data?.person.id;
  const [goneNote, setGoneNote] = useState(false);
  const loadedAll = query.isSuccess && !query.isFetching && !query.hasNextPage;
  useEffect(() => {
    if (!loadedAll || matterId === "") return;
    const present = new Set(events.map((event) => event.id));
    const drafts = draftsOf(queryClient);
    const gone = drafts.editedEventIds(matterId, person).filter((id) => !present.has(id));
    if (gone.length === 0) return;
    for (const id of gone) drafts.clear(editDraftKey(id));
    // After this pass, not inside it: the line is a consequence of the drop, not part of reading the timeline.
    queueMicrotask(() => setGoneNote(true));
  }, [loadedAll, events, matterId, person, queryClient]);
  const onEditGone = useCallback(() => setGoneNote(true), []);
  const groups = useMemo(() => groupByYear(events), [events]);

  let body;
  if (query.isPending) {
    body = <Skeleton />;
  } else if (query.isError && !query.data) {
    body = <ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />;
  } else if (events.length === 0) {
    // A new matter has no entries yet: the opening date still closes the spine, as it does under the entries of an older one.
    body = (
      <>
        <EmptyState>{t("empty")}</EmptyState>
        <p className="small muted mt-opened mt-opened-solo">{t("opened", { date: formatDate(openedOn) })}</p>
      </>
    );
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
                  <TimelineEntry event={event} onDeleted={onDeleted} onEditGone={onEditGone} />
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
      {matterId === "" ? null : (
        <ComposerBar
          key={matterId}
          matterId={matterId}
          businessDate={businessDate}
          archived={archived}
          onSaved={(event) => setFreshId(event.id)}
        />
      )}
      {goneNote ? (
        <div role="status" className="cf-draftnote">
          <span>{composer("edit.gone")}</span>
          <Button variant="link" size="sm" onClick={() => setGoneNote(false)}>
            {composer("draft.dismiss")}
          </Button>
        </div>
      ) : null}
      {body}
    </section>
  );
}
