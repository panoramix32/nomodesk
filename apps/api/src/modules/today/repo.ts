// Data access of Σήμερα (SPEC §4.1). Four queries whatever the number of steps and entries: the open dated steps of
// active matters up to the last day shown, the caller's one-click minutes per step today, the entries dated today and
// the two totals. Every query is scoped by practice_id and every join repeats it. The due counts of Φάκελοι use the
// same predicate as the steps of Σήμερα ({@link openDatedStepConditions}), so the two screens cannot disagree.
import { and, desc, eq, inArray, isNotNull, lte, sql, type SQL } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { actions, clients, events, matters, people } from "../../db/schema/index.js";
import { hhmm } from "../events/service.js";
import { chainLengthSql } from "../matters/repo.js";
import type { LoggedEventRow, TodayStepRow } from "./service.js";

/**
 * The steps Σήμερα shows (SPEC §4.1): open, with a due date, on an active matter of the practice. The query must join
 * `matters` (on id and practice_id) for the last condition.
 */
export function openDatedStepConditions(practiceId: string): SQL[] {
  return [
    eq(actions.practiceId, practiceId),
    eq(actions.status, "open"),
    isNotNull(actions.dueOn),
    eq(matters.status, "active"),
  ];
}

export const todayRepo = {
  /**
   * Open steps with a due date on active matters, due on or before `through`, with matter, client and owner. An archived
   * matter's steps never appear. `ownerPersonId` narrows to one owner (scope "me"). `loggedTodayMinutes` is filled by
   * {@link todayRepo.loggedMinutesByStep}.
   */
  async openSteps(
    db: Db | Tx,
    practiceId: string,
    through: string,
    ownerPersonId?: string,
  ): Promise<Array<Omit<TodayStepRow, "loggedTodayMinutes">>> {
    const conditions: SQL[] = [...openDatedStepConditions(practiceId), lte(actions.dueOn, through)];
    if (ownerPersonId) conditions.push(eq(actions.ownerPersonId, ownerPersonId));
    return (db as Db)
      .select({
        id: actions.id,
        matterId: actions.matterId,
        chainId: actions.chainId,
        position: actions.position,
        title: actions.title,
        howNote: actions.howNote,
        ownerPersonId: actions.ownerPersonId,
        dueOn: actions.dueOn,
        isDeadline: actions.isDeadline,
        dueSource: actions.dueSource,
        anchorLabel: actions.anchorLabel,
        offsetValue: actions.offsetValue,
        offsetUnit: actions.offsetUnit,
        status: actions.status,
        doneAt: actions.doneAt,
        doneBy: actions.doneBy,
        createdAt: actions.createdAt,
        updatedAt: actions.updatedAt,
        matterCode: matters.code,
        matterTitle: matters.title,
        clientId: matters.clientId,
        clientName: clients.name,
        clientShortName: clients.shortName,
        ownerName: people.fullName,
        ownerInitials: people.initials,
        chainLength: chainLengthSql(practiceId),
      })
      .from(actions)
      .innerJoin(matters, and(eq(matters.id, actions.matterId), eq(matters.practiceId, actions.practiceId)))
      .innerJoin(clients, and(eq(clients.id, matters.clientId), eq(clients.practiceId, matters.practiceId)))
      .innerJoin(people, and(eq(people.id, actions.ownerPersonId), eq(people.practiceId, actions.practiceId)))
      .where(and(...conditions));
  },

  /**
   * The office's open dated steps on active matters due before `day` and on `day` (the counts of Σήμερα with scope
   * `office`, and the kicker of Φάκελοι). One query; zeros for an empty practice.
   */
  async dueCounts(db: Db | Tx, practiceId: string, day: string): Promise<{ overdue: number; today: number }> {
    const rows = await (db as Db)
      .select({
        overdue: sql<number>`(count(*) filter (where ${actions.dueOn} < ${day}))::int`,
        today: sql<number>`(count(*) filter (where ${actions.dueOn} = ${day}))::int`,
      })
      .from(actions)
      .innerJoin(matters, and(eq(matters.id, actions.matterId), eq(matters.practiceId, actions.practiceId)))
      .where(and(...openDatedStepConditions(practiceId), lte(actions.dueOn, day)));
    return { overdue: rows[0]?.overdue ?? 0, today: rows[0]?.today ?? 0 };
  },

  /** The caller's one-click minutes dated `day`, per step. */
  async loggedMinutesByStep(
    db: Db | Tx,
    practiceId: string,
    personId: string,
    day: string,
    actionIds: readonly string[],
  ): Promise<Map<string, number>> {
    if (actionIds.length === 0) return new Map();
    const rows = await (db as Db)
      .select({
        actionId: events.sourceActionId,
        minutes: sql<number>`sum(${events.minutes})::int`,
      })
      .from(events)
      .where(
        and(
          eq(events.practiceId, practiceId),
          eq(events.source, "quick"),
          eq(events.authorPersonId, personId),
          eq(events.occurredOn, day),
          inArray(events.sourceActionId, [...actionIds]),
        ),
      )
      .groupBy(events.sourceActionId);
    return new Map(rows.flatMap((r) => (r.actionId ? [[r.actionId, r.minutes] as const] : [])));
  },

  /** Entries dated `day`, newest created first; `authorPersonId` narrows to one author (scope "me"). */
  async loggedEvents(db: Db | Tx, practiceId: string, day: string, authorPersonId?: string): Promise<LoggedEventRow[]> {
    const conditions: SQL[] = [eq(events.practiceId, practiceId), eq(events.occurredOn, day)];
    if (authorPersonId) conditions.push(eq(events.authorPersonId, authorPersonId));
    const rows = await (db as Db)
      .select({
        id: events.id,
        matterId: events.matterId,
        matterCode: matters.code,
        clientId: matters.clientId,
        clientName: clients.name,
        clientShortName: clients.shortName,
        occurredOn: events.occurredOn,
        startTime: events.startTime,
        endTime: events.endTime,
        minutes: events.minutes,
        kind: events.kind,
        note: events.note,
        billable: events.billable,
        source: events.source,
        authorPersonId: events.authorPersonId,
        authorName: people.fullName,
        authorInitials: people.initials,
        createdAt: events.createdAt,
      })
      .from(events)
      .innerJoin(matters, and(eq(matters.id, events.matterId), eq(matters.practiceId, events.practiceId)))
      .innerJoin(clients, and(eq(clients.id, matters.clientId), eq(clients.practiceId, matters.practiceId)))
      .innerJoin(people, and(eq(people.id, events.authorPersonId), eq(people.practiceId, events.practiceId)))
      .where(and(...conditions))
      .orderBy(desc(events.createdAt), desc(events.id));
    return rows.map((r) => ({ ...r, startTime: hhmm(r.startTime), endTime: hhmm(r.endTime) }));
  },
};
