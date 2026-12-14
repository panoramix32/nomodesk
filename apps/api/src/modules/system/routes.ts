// System routes (SPEC §2.4, §5, §6): `GET /health` for the container healthcheck and the deploy smoke test, and
// `GET /config`, the only carrier of the public flags `demoMode` and `mailEnabled`. Both are public.
import { routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { defineRoute } from "../../lib/route.js";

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
}
