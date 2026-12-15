// The per-user calendar feed (SPEC §4.10, §5, §5.1, §7, ADR-21).
//
// `GET /me/calendar-feed` reports whether the caller has a feed and when it was made and last fetched; never the token or
// the URL. `POST /me/calendar-feed` creates a feed or replaces it: a new token, its hash written over the old one in the
// same statement (the old URL answers 404 at once), the URL returned once, `Cache-Control: no-store`.
// `DELETE /me/calendar-feed` removes it. Creation, regeneration and revocation write one `feed_create` / `feed_revoke`
// row in the same transaction; a revocation of nothing changes nothing and writes no row.
//
// `GET /ical/:token/nomodesk.ics` is public: the token is the credential. `:token` is a plain string (no length or
// pattern rule), so a malformed value is hashed and looked up like any other. Unknown, revoked, replaced and an inactive
// owner's tokens all take one path (the lookup finds no row) and answer the same 404. Limits (lib/rate-limit.ts):
//   - 30 unknown-token requests per hour per IP. The budget is checked before the lookup for every request, so once an
//     IP has spent it even a valid token answers 429 there: a 429-versus-200 difference would otherwise be an oracle.
//     Only a request whose token is not found is counted.
//   - 60 fetches per hour per token, keyed by the token's hash, counted once the token is known.
// A served feed writes one `feed_read` row (owner as actor, the caller's IP) and the fetch time in one transaction
// before the body is sent; a failed audit insert fails the request (fail closed). The token never reaches a log line
// (request logs carry the route pattern, plugins/logging.ts), an audit row, a problem body or a rate-limit key.
import { PROBLEM_CODES, routes } from "@nomodesk/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { withTransaction } from "../../db/client.js";
import { auditEntryFor } from "../../lib/audit.js";
import { problem } from "../../lib/problem.js";
import { limit } from "../../lib/rate-limit.js";
import { defineRoute } from "../../lib/route.js";
import { requireAuth } from "../practice/auth.js";
import { buildIcs } from "./ics.js";
import { icalRepo } from "./repo.js";
import { FEED_CACHE_CONTROL, FEED_LIMITS, feedWindow, tokenLimitKey, unknownTokenLimitKey } from "./service.js";
import { feedUrl, hashFeedToken, newFeedToken, sameFeedHash } from "./token.js";

const ENTITY = "calendar_feed";

/** The token of a feed request, whatever it looks like (the route has validated only that it is a string). */
const tokenOf = (request: FastifyRequest): string => {
  const token = (request.params as { token?: unknown } | undefined)?.token;
  return typeof token === "string" ? token : "";
};

export default async function icalRoutes(app: FastifyInstance): Promise<void> {
  const unknownLimit = limit(app, { ...FEED_LIMITS.unknownPerIp, key: (request) => unknownTokenLimitKey(request.ip) });
  const tokenLimit = limit(app, {
    ...FEED_LIMITS.perToken,
    key: (request) => tokenLimitKey(hashFeedToken(tokenOf(request))),
  });
  const notFound = () => problem(404, PROBLEM_CODES.notFound);

  defineRoute(app, routes.calendarFeedStatus, async (request, reply) => {
    const auth = requireAuth(request);
    const row = await icalRepo.status(app.db, auth.practiceId, auth.personId);
    reply.header("cache-control", "no-store");
    return {
      active: row !== null,
      createdAt: row ? row.createdAt.toISOString() : null,
      lastUsedAt: row?.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    };
  });

  defineRoute(app, routes.calendarFeedCreate, async (request, reply) => {
    const auth = requireAuth(request);
    const token = newFeedToken();
    const created = await withTransaction(app.db, async (tx) => {
      const row = await icalRepo.upsert(tx, auth.practiceId, auth.personId, hashFeedToken(token));
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "feed_create",
          entityType: ENTITY,
          entityId: row.feedId,
          meta: { fields: ["tokenHash", "createdAt"], replacedCount: row.replaced ? 1 : 0 },
        }),
      );
      return row;
    });
    reply.header("cache-control", "no-store");
    return { url: feedUrl(app.config.PUBLIC_API_URL, token), createdAt: created.createdAt.toISOString() };
  });

  defineRoute(app, routes.calendarFeedRevoke, async (request) => {
    const auth = requireAuth(request);
    await withTransaction(app.db, async (tx) => {
      const feedId = await icalRepo.revoke(tx, auth.practiceId, auth.personId);
      if (feedId === null) return;
      await app.audit.record(
        tx,
        auditEntryFor(request, { action: "feed_revoke", entityType: ENTITY, entityId: feedId, meta: { count: 1 } }),
      );
    });
  });

  defineRoute(app, routes.calendarFeedIcs, async (request, reply) => {
    await unknownLimit.check(request);
    const tokenHash = hashFeedToken(request.params.token);
    const feed = await icalRepo.findByHash(app.db, tokenHash);
    if (!feed || !sameFeedHash(feed.tokenHash, tokenHash)) {
      await unknownLimit.hit(request);
      throw notFound();
    }
    await tokenLimit.consume(request);

    const window = feedWindow(app.clock.today());
    const body = await withTransaction(app.db, async (tx) => {
      // Re-checked under the row lock: a revocation or replacement committed since the lookup wins.
      if (!(await icalRepo.touch(tx, feed.feedId, tokenHash))) throw notFound();
      const events = await icalRepo.feedSteps(tx, feed.practiceId, feed.personId, window);
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          practiceId: feed.practiceId,
          actorPersonId: feed.personId,
          action: "feed_read",
          entityType: ENTITY,
          entityId: feed.feedId,
          meta: { count: events.length },
        }),
      );
      return buildIcs({ events, generatedAt: app.clock.now(), webUrl: app.config.PUBLIC_WEB_URL });
    });
    reply.header("cache-control", FEED_CACHE_CONTROL);
    return body;
  });
}
