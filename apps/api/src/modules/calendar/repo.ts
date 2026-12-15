// Data access of Ημερολόγιο (SPEC §4.1, §5). Two queries whatever the number of days, steps and entries: the open dated
// steps of active matters due inside the range (index `actions_practice_status_due_idx`) and the entries of active
// matters dated inside the range (index `events_practice_occurred_idx`). The range is at most 62 days (`CalendarQuery`),
// so both reads are bounded. Every query is scoped by practice_id and every join repeats it.
import { and, asc, between, eq } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { actions, clients, events, matters, people } from "../../db/schema/index.js";
import { hhmm } from "../events/service.js";
import { chainLengthSql } from "../matters/repo.js";
import { openDatedStepConditions } from "../today/repo.js";
import type { LoggedEventRow, TodayStepRow } from "../today/service.js";

export const calendarRepo = {
  /**
   * Open steps with a due date between `from` and `to` (both included) on active matters, with matter, client and owner;
   * the same predicate as Σήμερα. `loggedTodayMinutes` is filled by the caller.
   */
  async dueSteps(db: Db | Tx, practiceId: string, from: string, to: string): Promise<Array<Omit<TodayStepRow, "loggedTodayMinutes">>> {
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
      .where(and(...openDatedStepConditions(practiceId), between(actions.dueOn, from, to)))
      .orderBy(asc(actions.dueOn), asc(matters.code), asc(actions.id));
  },

  /** Entries dated between `from` and `to` (both included) on active matters, with client and author. */
  async entries(db: Db | Tx, practiceId: string, from: string, to: string): Promise<LoggedEventRow[]> {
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
      .where(and(eq(events.practiceId, practiceId), eq(matters.status, "active"), between(events.occurredOn, from, to)))
      .orderBy(asc(events.occurredOn), asc(events.createdAt), asc(events.id));
    return rows.map((r) => ({ ...r, startTime: hhmm(r.startTime), endTime: hhmm(r.endTime) }));
  },
};
