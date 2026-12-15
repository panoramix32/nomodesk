// Data access of the lookup (SPEC §4.7). Every statement is scoped by practice_id and every join repeats it. The query
// text only ever travels as a bound parameter, already normalised and escaped (text.ts). Every statement has its own
// LIMIT, so what a query matches never decides how much is read or sent; the counts and next steps are then read for
// the handful of rows kept (at most 5 clients, 6 matters), never per matching row.
//
// Plan notes (lookup-plan.int.test.ts asserts them on a few thousand rows): the clients and matters of one practice are
// scanned once with the filter, top-N sorted; counts, next steps and matter details come from index lookups on the kept
// ids. A trigram index on the name columns would turn the scan into an index lookup; it is a migration, so it is the
// architect's call (reported with the card).
import { and, asc, eq, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { actions, matters, people } from "../../db/schema/index.js";
import { chainLengthSql } from "../matters/repo.js";
import type { StepSummaryRow } from "../matters/service.js";
import { containsPattern, LIKE_ESCAPE, normalizedSql, prefixPattern } from "./text.js";

export const MAX_CLIENTS = 5;
export const MAX_MATTERS = 6;
export const MAX_RECENT_CLIENTS = 4;
export const MAX_RECENT_MATTERS = 4;

export interface LookupClientRow {
  id: string;
  name: string;
  shortName: string | null;
  city: string | null;
}

export interface MatterCountRow {
  clientId: string;
  activeCount: number;
  archivedCount: number;
}

export interface LookupMatterRow {
  id: string;
  code: string;
  title: string;
  status: "active" | "archived";
  clientId: string;
  clientName: string;
  clientShortName: string | null;
  categoryName: string;
  openedOn: string;
}

const esc = sql.raw(`'${LIKE_ESCAPE}'`);

/** Script of a normalised name, as `compareNameKeys` ranks it: Greek, then Latin, then the rest. */
const scriptRank = sql`case when c.name_search ~ '^[\\u0370-\\u03ff\\u1f00-\\u1fff]' then 0 when c.name_search ~ '^[a-z]' then 1 else 2 end`;

function idList(ids: readonly string[]) {
  return sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );
}

async function rows<T extends Record<string, unknown>>(db: Db | Tx, statement: SQL): Promise<T[]> {
  const result = await (db as Db).execute<T>(statement);
  return result.rows as T[];
}

export const searchRepo = {
  /**
   * Clients whose normalised name or short name contains the query, those that start with it first, then by name (Greek
   * before Latin, by code point of the normalised name, SPEC §4.11); at most `MAX_CLIENTS`.
   */
  async searchClients(db: Db | Tx, practiceId: string, query: string): Promise<LookupClientRow[]> {
    const contains = containsPattern(query);
    const prefix = prefixPattern(query);
    const shortName = normalizedSql("c.short_name");
    const found = await rows<{ id: string; name: string; short_name: string | null; city: string | null }>(
      db,
      sql`select c.id, c.name, c.short_name, c.city
        from clients c
        where c.practice_id = ${practiceId}
          and (c.name_search like ${contains} escape ${esc} or ${shortName} like ${contains} escape ${esc})
        order by
          case when c.name_search like ${prefix} escape ${esc} or ${shortName} like ${prefix} escape ${esc} then 0 else 1 end,
          ${scriptRank},
          c.name_search collate "C",
          c.name collate "C",
          c.id
        limit ${MAX_CLIENTS}`,
    );
    return found.map((r) => ({ id: r.id, name: r.name, shortName: r.short_name, city: r.city }));
  },

  /** The four clients with the latest entries (event date, then start time, then creation, newest first). */
  async recentClients(db: Db | Tx, practiceId: string): Promise<LookupClientRow[]> {
    const found = await rows<{ id: string; name: string; short_name: string | null; city: string | null }>(
      db,
      sql`select c.id, c.name, c.short_name, c.city
        from (
          select distinct on (m.client_id) m.client_id, e.occurred_on, e.start_time, e.created_at, e.id as event_id
          from events e
          join matters m on m.id = e.matter_id and m.practice_id = e.practice_id
          where e.practice_id = ${practiceId}
          order by m.client_id, e.occurred_on desc, e.start_time desc nulls last, e.created_at desc, e.id desc
        ) latest
        join clients c on c.id = latest.client_id and c.practice_id = ${practiceId}
        order by latest.occurred_on desc, latest.start_time desc nulls last, latest.created_at desc, latest.event_id desc
        limit ${MAX_RECENT_CLIENTS}`,
    );
    return found.map((r) => ({ id: r.id, name: r.name, shortName: r.short_name, city: r.city }));
  },

  /** Active and archived matter counts of the given clients (a client without matters is absent). */
  async matterCounts(db: Db | Tx, practiceId: string, clientIds: readonly string[]): Promise<MatterCountRow[]> {
    if (clientIds.length === 0) return [];
    const found = await rows<{ client_id: string; active_count: number; archived_count: number }>(
      db,
      sql`select client_id,
          (count(*) filter (where status = 'active'))::int as active_count,
          (count(*) filter (where status = 'archived'))::int as archived_count
        from matters
        where practice_id = ${practiceId} and client_id in (${idList(clientIds)})
        group by client_id`,
    );
    return found.map((r) => ({ clientId: r.client_id, activeCount: r.active_count, archivedCount: r.archived_count }));
  },

  /**
   * Matters whose code, title, client (name or short name) or category contains the query: active before archived,
   * newest opening first, then code descending; at most `MAX_MATTERS`.
   */
  async searchMatters(db: Db | Tx, practiceId: string, query: string): Promise<LookupMatterRow[]> {
    const contains = containsPattern(query);
    const found = await rows<{
      id: string;
      code: string;
      title: string;
      status: "active" | "archived";
      client_id: string;
      client_name: string;
      client_short_name: string | null;
      category_name: string;
      opened_on: string;
    }>(
      db,
      sql`select m.id, m.code, m.title, m.status, m.client_id, c.name as client_name, c.short_name as client_short_name,
          cat.name as category_name, m.opened_on::text as opened_on
        from matters m
        join clients c on c.id = m.client_id and c.practice_id = m.practice_id
        join categories cat on cat.id = m.category_id and cat.practice_id = m.practice_id
        where m.practice_id = ${practiceId}
          and (${normalizedSql("m.code")} like ${contains} escape ${esc}
            or m.title_search like ${contains} escape ${esc}
            or c.name_search like ${contains} escape ${esc}
            or ${normalizedSql("c.short_name")} like ${contains} escape ${esc}
            or ${normalizedSql("cat.name")} like ${contains} escape ${esc})
        order by (m.status = 'active') desc, m.opened_on desc, m.code desc, m.id
        limit ${MAX_MATTERS}`,
    );
    return found.map(toMatterRow);
  },

  /**
   * Up to four active matters with an open step overdue or due on the business date, earliest due date first, then by
   * code (the "recent" list). The earliest such date of each matter decides.
   */
  async dueMatters(db: Db | Tx, practiceId: string, businessDate: string): Promise<LookupMatterRow[]> {
    const found = await rows<{
      id: string;
      code: string;
      title: string;
      status: "active" | "archived";
      client_id: string;
      client_name: string;
      client_short_name: string | null;
      category_name: string;
      opened_on: string;
    }>(
      db,
      sql`select m.id, m.code, m.title, m.status, m.client_id, c.name as client_name, c.short_name as client_short_name,
          cat.name as category_name, m.opened_on::text as opened_on
        from (
          select a.matter_id, min(a.due_on) as due_on
          from actions a
          join matters am on am.id = a.matter_id and am.practice_id = a.practice_id and am.status = 'active'
          where a.practice_id = ${practiceId} and a.status = 'open' and a.due_on is not null and a.due_on <= ${businessDate}::date
          group by a.matter_id
        ) due
        join matters m on m.id = due.matter_id and m.practice_id = ${practiceId}
        join clients c on c.id = m.client_id and c.practice_id = m.practice_id
        join categories cat on cat.id = m.category_id and cat.practice_id = m.practice_id
        order by due.due_on, m.code, m.id
        limit ${MAX_RECENT_MATTERS}`,
    );
    return found.map(toMatterRow);
  },

  /**
   * The next step of each of the given active matters: its earliest open dated step (date, then chain position, then
   * creation), with chain position and length. The same order and columns as `mattersRepo.nextSteps`, restricted to the
   * matters the lookup shows instead of every active matter of the practice.
   */
  async nextSteps(db: Db | Tx, practiceId: string, matterIds: readonly string[]): Promise<StepSummaryRow[]> {
    if (matterIds.length === 0) return [];
    return (db as Db)
      .selectDistinctOn([actions.matterId], {
        id: actions.id,
        matterId: actions.matterId,
        matterCode: matters.code,
        title: actions.title,
        dueOn: actions.dueOn,
        isDeadline: actions.isDeadline,
        anchorLabel: actions.anchorLabel,
        ownerPersonId: actions.ownerPersonId,
        ownerName: people.fullName,
        ownerInitials: people.initials,
        chainPosition: actions.position,
        chainLength: chainLengthSql(practiceId),
      })
      .from(actions)
      .innerJoin(matters, and(eq(matters.id, actions.matterId), eq(matters.practiceId, actions.practiceId)))
      .innerJoin(people, and(eq(people.id, actions.ownerPersonId), eq(people.practiceId, actions.practiceId)))
      .where(
        and(
          eq(actions.practiceId, practiceId),
          eq(actions.status, "open"),
          isNotNull(actions.dueOn),
          eq(matters.practiceId, practiceId),
          eq(matters.status, "active"),
          inArray(actions.matterId, [...matterIds]),
        ),
      )
      .orderBy(
        actions.matterId,
        asc(actions.dueOn),
        sql`${actions.position} asc nulls last`,
        asc(actions.createdAt),
        asc(actions.id),
      );
  },
};

function toMatterRow(r: {
  id: string;
  code: string;
  title: string;
  status: "active" | "archived";
  client_id: string;
  client_name: string;
  client_short_name: string | null;
  category_name: string;
  opened_on: string;
}): LookupMatterRow {
  return {
    id: r.id,
    code: r.code,
    title: r.title,
    status: r.status,
    clientId: r.client_id,
    clientName: r.client_name,
    clientShortName: r.client_short_name,
    categoryName: r.category_name,
    openedOn: r.opened_on,
  };
}
