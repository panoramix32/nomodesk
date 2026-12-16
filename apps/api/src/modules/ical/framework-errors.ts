// Fastify's framework errors (the `frameworkErrors` option of buildApp, scope extension of T-30, ruling 15 Dec 2026).
// Two URLs never reach a route by themselves: a path whose percent-encoding does not decode (FST_ERR_BAD_URL, `%E0%A4`)
// and a path parameter longer than the router's bound (FST_ERR_MAX_PARAM_LENGTH). Fastify would answer them itself, with
// a JSON body that echoes the raw URL and without the API's hooks (security headers, request id). The calendar feed
// makes this matter: `/ical/<token>/nomodesk.ics` must answer a malformed token exactly like an unknown one (SPEC
// §4.10), counted against the IP's unknown-token budget, and its raw URL may hold a token.
//
// So such a request is routed again through the whole pipeline (`server.routing`) with a URL that always routes,
// whatever the error and whatever else is wrong with the URL ({@link normalisedUrl}), segment by segment:
//   1. a segment that does not decode has every `%` taken literally (`%` -> `%25`), so it decodes to the text sent;
//   2. then a segment longer than MAX_PARAM_LENGTH characters (raw, which bounds its decoded length) becomes `-`.
// After both steps every segment decodes and is within the bound, so the router can raise neither error again. On the
// feed the token is then hashed, missed and answered by the feed's own 404 (or 429 once the IP's budget is spent); a
// token we issued is 43 characters, so nothing that needed rewriting can be one. Elsewhere a route's zod schema answers
// 400 or the not-found handler 404, in the house problem format.
//
// Belt and braces: should the rerouted request raise a framework error after all (unreachable by the argument above,
// and checked by a fuzz test), it is routed once more to a fixed URL that routes cleanly: `/ical/-/nomodesk.ics` for a
// path under `/ical/` (the feed's unknown-token answer, hooks and accounting included) and `/-` elsewhere (the
// not-found handler). Only a third framework error for one request would get a problem sent from here, with a warning;
// fixed URLs cannot raise one. Nothing here logs the URL.
import type { IncomingMessage } from "node:http";
import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { resolveProblem, sendProblem } from "../../plugins/errors.js";

/** The router's bound on one path parameter (`routerOptions.maxParamLength`): room for a 500-character token and more. */
export const MAX_PARAM_LENGTH = 1024;
/** What an over-long path segment becomes when the request is routed again. */
export const OVERLONG_SEGMENT = "-";
export const FEED_PREFIX = "/ical/";
export const FEED_FALLBACK_URL = "/ical/-/nomodesk.ics";
export const OTHER_FALLBACK_URL = "/-";
export const FALLBACK_LOG_TEXT = "framework error after two reroutes";

const REROUTES = Symbol.for("nomodesk.framework-error.reroutes");
const FIRST_TARGET = Symbol.for("nomodesk.framework-error.first-target");
type RawRequest = IncomingMessage & { [REROUTES]?: number; [FIRST_TARGET]?: string };

/**
 * The request target as the client sent it: the URL before the first reroute of {@link handleFrameworkError}, else the
 * raw URL. The feed judges its canonical path on this (canonical.ts), never on a rewritten URL. Never logged.
 */
export function firstTarget(raw: IncomingMessage): string {
  return (raw as RawRequest)[FIRST_TARGET] ?? raw.url ?? "/";
}

function decodes(segment: string): boolean {
  try {
    decodeURIComponent(segment);
    return true;
  } catch {
    return false;
  }
}

/** Path and query (from the first `?` or `#`, as the router splits them) of a request target; an origin is dropped. */
function splitTarget(url: string): { path: string; query: string } {
  const target = url.replace(/^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/?#]*/, "");
  const cut = target.search(/[?#]/);
  const path = cut === -1 ? target : target.slice(0, cut);
  const query = cut === -1 ? "" : target.slice(cut);
  return { path: path.startsWith("/") ? path : `/${OVERLONG_SEGMENT}`, query };
}

/** A URL the router can take: every path segment decodes and is at most MAX_PARAM_LENGTH characters. */
export function normalisedUrl(url: string): string {
  const { path, query } = splitTarget(url);
  const segments = path.split("/").map((segment) => {
    const decodable = decodes(segment) ? segment : segment.replace(/%/g, "%25");
    return decodable.length > MAX_PARAM_LENGTH ? OVERLONG_SEGMENT : decodable;
  });
  return `${segments.join("/")}${query}`;
}

/** The fixed URL of the second reroute. */
export function fallbackUrl(url: string): string {
  return splitTarget(url).path.startsWith(FEED_PREFIX) ? FEED_FALLBACK_URL : OTHER_FALLBACK_URL;
}

/** The `frameworkErrors` option of buildApp. */
export function handleFrameworkError(error: FastifyError, request: FastifyRequest, reply: FastifyReply): void {
  const raw = request.raw as RawRequest;
  const reroutes = raw[REROUTES] ?? 0;
  if (reroutes < 2) {
    const url = raw.url ?? "/";
    if (reroutes === 0) raw[FIRST_TARGET] = url;
    raw[REROUTES] = reroutes + 1;
    raw.url = reroutes === 0 ? normalisedUrl(url) : fallbackUrl(url);
    request.server.routing(raw, reply.raw);
    return;
  }
  const resolved = resolveProblem(error);
  request.log.warn({ status: resolved.status, code: error.code }, FALLBACK_LOG_TEXT);
  sendProblem(request, reply, resolved.status, resolved.code, resolved.extra);
}
