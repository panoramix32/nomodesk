// System routes (SPEC §2.4, §2.5, §5, §6, §7): `GET /health` for the container healthcheck and the deploy smoke test,
// `GET /config`, the only carrier of the public flags `demoMode` and `mailEnabled` (both public), and
// `GET /business-date`, the Athens civil date of the business clock for a signed-in user (ADR-27).
//
// `GET /business-date` is deliberately not recorded in the audit log (SPEC §7, ADR-27): it answers one date, reads no
// table and returns no personal data, so a row would record nothing about a client while the screens that need the date
// ask it on every page view; recording it would fill the access log with views of nothing. It is a light read: no
// database statement, no write, no audit row. It is sent with `Cache-Control: no-store` so that neither the browser nor
// Caddy keeps a date across midnight in Athens. The session is still required (auth `user`, 401 without one, by the
// default-deny hook) because the business date is the office's, not a public value.
import { routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { defineRoute } from "../../lib/route.js";
import { requireAuth } from "../practice/auth.js";
import { businessDateAnswer } from "./service.js";

export default async function systemRoutes(app: FastifyInstance): Promise<void> {
  defineRoute(app, routes.health, async (_request, reply) => {
    const report = await app.health.run();
    const { db = "error", storage } = report.checks;
    reply.code(report.status === "ok" ? 200 : 503);
    return {
      status: report.status,
      db,
      version: app.config.APP_VERSION,
      ...(storage !== undefined ? { storage } : {}),
    };
  });

  defineRoute(app, routes.config, async () => ({
    demoMode: app.config.DEMO_MODE,
    mailEnabled: Boolean(app.config.SMTP_URL),
    version: app.config.APP_VERSION,
  }));

  defineRoute(app, routes.businessDate, async (request, reply) => {
    requireAuth(request);
    reply.header("cache-control", "no-store");
    return businessDateAnswer(app.clock);
  });
}
