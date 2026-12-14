// `GET /today` (SPEC §4.1, §5, §7): Σήμερα in one answer. "Today" is the Europe/Athens civil date of the business
// clock (never the system time or SQL now()) and the answer carries it as `date`. An aggregate view: one `view` audit
// row (entity `today`, the number of steps shown) is written after the queries and before the answer; a failed insert
// fails the request with 500 and no data. Every user reads the whole office's steps (SPEC §6.1); `scope=me` narrows
// the steps to the caller's and the logged entries to the caller's own.
import { addOffset, routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { auditEntryFor } from "../../lib/audit.js";
import { defineRoute } from "../../lib/route.js";
import { eventsRepo } from "../events/repo.js";
import { requireAuth } from "../practice/auth.js";
import { todayRepo } from "./repo.js";
import { buildToday, todayStepCount, UPCOMING_DAYS } from "./service.js";

export default async function todayRoutes(app: FastifyInstance): Promise<void> {
  defineRoute(app, routes.today, async (request) => {
    const auth = requireAuth(request);
    const { scope } = request.query;
    const today = app.clock.today();
    const mine = scope === "me" ? auth.personId : undefined;

    const open = await todayRepo.openSteps(app.db, auth.practiceId, addOffset(today, UPCOMING_DAYS, "days"), mine);
    const [byStep, logged, minutes] = await Promise.all([
      todayRepo.loggedMinutesByStep(app.db, auth.practiceId, auth.personId, today, open.map((s) => s.id)),
      todayRepo.loggedEvents(app.db, auth.practiceId, today, mine),
      eventsRepo.minutesOn(app.db, auth.practiceId, today, auth.personId),
    ]);
    const steps = open.map((s) => ({ ...s, loggedTodayMinutes: byStep.get(s.id) ?? 0 }));
    const response = buildToday({ today, scope, steps, logged, minutes });

    await app.audit.record(
      app.db,
      auditEntryFor(request, {
        action: "view",
        entityType: "today",
        meta: { count: todayStepCount(response) },
      }),
    );
    return response;
  });
}
