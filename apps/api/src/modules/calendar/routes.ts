// `GET /calendar` (SPEC §4.10, §5, §7): per day of an inclusive range of at most 62 days (refused with 400 by
// `CalendarQuery` before the handler runs) the open steps due that day on active matters and the entries dated that day.
// Every user reads the whole office (SPEC §6.1); every query is scoped by the caller's practice. An aggregate view: one
// `view` audit row (entity `calendar`, counts only) is written after the queries and before the answer; a failed insert
// fails the request with 500 and no data. `loggedTodayMinutes` is the caller's one-click time today, as on Σήμερα,
// "today" being the Athens civil date of the business clock.
import { routes } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { auditEntryFor } from "../../lib/audit.js";
import { defineRoute } from "../../lib/route.js";
import { requireAuth } from "../practice/auth.js";
import { todayRepo } from "../today/repo.js";
import { calendarRepo } from "./repo.js";
import { buildCalendar, calendarCounts } from "./service.js";

export default async function calendarRoutes(app: FastifyInstance): Promise<void> {
  defineRoute(app, routes.calendar, async (request) => {
    const auth = requireAuth(request);
    const { from, to } = request.query;
    const today = app.clock.today();

    const [due, entries] = await Promise.all([
      calendarRepo.dueSteps(app.db, auth.practiceId, from, to),
      calendarRepo.entries(app.db, auth.practiceId, from, to),
    ]);
    const logged = await todayRepo.loggedMinutesByStep(app.db, auth.practiceId, auth.personId, today, due.map((s) => s.id));
    const steps = due.map((s) => ({ ...s, loggedTodayMinutes: logged.get(s.id) ?? 0 }));
    const response = buildCalendar({ from, to, steps, events: entries });

    await app.audit.record(
      app.db,
      auditEntryFor(request, { action: "view", entityType: "calendar", meta: calendarCounts(response) }),
    );
    return response;
  });
}
