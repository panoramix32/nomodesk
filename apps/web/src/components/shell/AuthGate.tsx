"use client";
import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { ErrorState, Skeleton } from "@/components/ui";
import { useMe } from "@/lib/me";
import { isUnauthenticated } from "@/lib/problems";

/** `/signin?next=<current path>`; the sign-in page validates `next` before it uses it. */
export function signInUrl(next: string): string {
  return `/signin?next=${encodeURIComponent(next)}`;
}

/**
 * Renders its children only for a signed-in person. An unauthenticated answer (401) from GET /me sends the browser to
 * the sign-in page with the page it wanted in `next`; any other failure shows an error state with a retry button.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const unauthenticated = me.isError && isUnauthenticated(me.error);

  useEffect(() => {
    if (unauthenticated) router.replace(signInUrl(window.location.pathname + window.location.search));
  }, [unauthenticated, router]);

  if (me.isSuccess) return <>{children}</>;
  if (me.isError && !unauthenticated) {
    return (
      <div className="wrap">
        <ErrorState error={me.error} onRetry={() => void me.refetch()} retrying={me.isFetching} heading="h1" />
      </div>
    );
  }
  return (
    <div className="wrap">
      <Skeleton />
    </div>
  );
}
