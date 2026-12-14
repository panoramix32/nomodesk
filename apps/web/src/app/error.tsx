"use client";
import { ErrorState } from "@/components/ui";
import { Main } from "@/components/shell/Main";

/**
 * Error boundary of every route. It shows the generic Greek text and a code for support (the request id of a failed API
 * call, or the digest Next gives a server render error); the message and stack of the exception stay in the logs.
 */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const requestId = (error as { requestId?: unknown }).requestId;
  return (
    <Main className="center-page">
      <ErrorState
        heading="h1"
        {...(typeof requestId === "string" && requestId !== "" ? { requestId } : {})}
        {...(error.digest ? { digest: error.digest } : {})}
        onRetry={reset}
      />
    </Main>
  );
}
