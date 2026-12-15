// Fastify's framework errors (the `frameworkErrors` option of buildApp, scope extension of T-30, ruling 15 Dec 2026).
// Two URLs never reach a route by themselves: a path whose percent-encoding does not decode (FST_ERR_BAD_URL, `%E0%A4`)
// and a path parameter longer than the router's bound (FST_ERR_MAX_PARAM_LENGTH). Fastify would answer them itself, with
// a JSON body that echoes the raw URL and without the API's hooks (security headers, request id). The calendar feed
// makes this matter: `/ical/<token>/nomodesk.ics` must answer a malformed token exactly like an unknown one (SPEC
// §4.10), and its raw URL may hold a token.
//
// So such a request is routed again, once, through the whole pipeline (`server.routing`) with a URL that does route:
//   - a bad encoding: every `%` of the path is taken literally (`%` -> `%25`), so the segment decodes to the text that
//     was sent. On the feed that text is hashed, found unknown and answered by the same 404 (and counted against the
//     unknown-token budget of the IP) as any unknown token; elsewhere a route's zod schema answers 400 or the not-found
//     handler 404, in the house problem format.
//   - an over-long parameter: the segment is replaced by `-`. A token longer than MAX_PARAM_LENGTH cannot be one we
//     issued (43 characters), so the feed answers its unknown-token 404; an id parameter answers 400 from zod.
// Anything else, or a second framework error for the same request, gets the problem the error handler would send for
// the error's status. Nothing here logs the URL.
import type { IncomingMessage } from "node:http";
import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { resolveProblem, sendProblem } from "../../plugins/errors.js";

/** The router's bound on one path parameter (`routerOptions.maxParamLength`): room for a 500-character token and more. */
export const MAX_PARAM_LENGTH = 1024;
/** What an over-long path segment becomes when the request is routed again. */
export const OVERLONG_SEGMENT = "-";

const REROUTED = Symbol.for("nomodesk.framework-error.rerouted");
type RawRequest = IncomingMessage & { [REROUTED]?: true };

function decodedLength(segment: string): number {
  try {
    return decodeURIComponent(segment).length;
  } catch {
    return segment.length;
  }
}

/** The URL to route again for a framework error, or null when the error is not one of the two that can be rerouted. */
export function reroutedUrl(code: string, url: string): string | null {
  const q = url.indexOf("?");
  const path = q === -1 ? url : url.slice(0, q);
  const query = q === -1 ? "" : url.slice(q);
  if (code === "FST_ERR_BAD_URL") return `${path.replace(/%/g, "%25")}${query}`;
  if (code === "FST_ERR_MAX_PARAM_LENGTH") {
    const segments = path.split("/").map((s) => (decodedLength(s) > MAX_PARAM_LENGTH ? OVERLONG_SEGMENT : s));
    return `${segments.join("/")}${query}`;
  }
  return null;
}

/** The `frameworkErrors` option of buildApp. */
export function handleFrameworkError(error: FastifyError, request: FastifyRequest, reply: FastifyReply): void {
  const raw = request.raw as RawRequest;
  const next = raw[REROUTED] ? null : reroutedUrl(error.code, raw.url ?? "/");
  if (next !== null) {
    raw[REROUTED] = true;
    raw.url = next;
    request.server.routing(raw, reply.raw);
    return;
  }
  const resolved = resolveProblem(error);
  request.log.info({ status: resolved.status, code: error.code }, "framework error");
  sendProblem(request, reply, resolved.status, resolved.code, resolved.extra);
}
