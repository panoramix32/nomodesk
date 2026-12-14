// Liveness of the web server: 200 without a session, no API call, never cached. Used by the Docker HEALTHCHECK, `pnpm dev`
// and the e2e harness to see that the web process is up.
export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json(
    { status: "ok", version: process.env.APP_VERSION ?? "0.0.0-dev" },
    { headers: { "cache-control": "no-store" } },
  );
}
