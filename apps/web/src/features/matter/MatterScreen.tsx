"use client";
import { isApiError } from "@nomodesk/api-client";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, LinkButton, QueryBoundary, Skeleton } from "@/components/ui";
import { MatterHeader } from "./header/MatterHeader";
import { useMatterPage, useTimeline } from "./queries";
import { MatterSidebar } from "./sidebar/MatterSidebar";
import { MatterSteps } from "./steps/MatterSteps";
import { MatterTimeline } from "./timeline/MatterTimeline";
import "./matter.css";

/** A matter that is not in the practice (404) or whose id is not an id at all (400). */
function MatterNotFound() {
  const t = useTranslations("matter");
  const nav = useTranslations("common.nav");
  return (
    <EmptyState
      action={
        <LinkButton href="/register" variant="secondary" size="sm">
          {nav("register")}
        </LinkButton>
      }
    >
      {t("notFound")}
    </EmptyState>
  );
}

/** The matter page: header, the three columns (people and time, timeline, steps) or one of the shared states. */
export function MatterScreen() {
  const params = useParams<{ matterId?: string; id?: string }>();
  const matterId = params.matterId ?? params.id ?? "";
  const query = useMatterPage(matterId);
  // Started together with the page: the header and the first entries appear in one step.
  const timeline = useTimeline(matterId);

  if (query.isError && isApiError(query.error) && (query.error.status === 404 || query.error.status === 400)) {
    return <MatterNotFound />;
  }

  return (
    <QueryBoundary query={query}>
      {(page) =>
        timeline.isPending ? (
          <Skeleton />
        ) : (
          <div className="mt">
            <MatterHeader page={page} />
            <div className="mt-grid">
              <MatterSidebar page={page} />
              <MatterTimeline query={timeline} openedOn={page.matter.openedOn} />
              <MatterSteps page={page} />
            </div>
          </div>
        )
      }
    </QueryBoundary>
  );
}
