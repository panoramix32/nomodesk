// Data access of matters and of the read models built on them: the register, the matter page and the per-matter "last
// entry" and "next step" used by the register and the client card (SPEC §3, §4.7, §5). Every query is scoped by
// practice_id, and every join repeats it, so a row of another practice can never be joined in. Each read model is a
// fixed number of queries whatever the number of matters (no N+1): `distinct on` picks one row per matter.
import { PROBLEM_CODES } from "@nomodesk/shared";
import { and, asc, desc, eq, inArray, isNotNull, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db, Tx } from "../../db/client.js";
import {
  actions,
  categories,
  chains,
  clients,
  events,
  matterAnchorDates,
  matterPeople,
  matters,
  people,
  templateAnchors,
  templates,
} from "../../db/schema/index.js";
import { problem } from "../../lib/problem.js";
import type {
  AnchorDateRow,
  ChainRow,
  ClientMatterRow,
  EventSummaryRow,
  MatterPersonRow,
  MatterTimeRow,
  RegisterClientRow,
  RegisterLastEventRow,
  RegisterMatterRow,
  StepRow,
  StepSummaryRow,
} from "./service.js";

export type MatterRow = typeof matters.$inferSelect;

/**
 * Which matters a per-matter read covers: one client's, the matters of a list of clients, a list of matters, and/or only
 * the active ones. The conditions add up. An empty list covers no matter (never "all matters"): `matterIds: []` and
 * `clientIds: []` read no row.
 */
export interface MatterScope {
  clientId?: string;
  clientIds?: readonly string[] | undefined;
  matterIds?: readonly string[] | undefined;
  activeOnly?: boolean;
}

function scopeConditions(practiceId: string, scope: MatterScope): SQL[] {
  const conditions: SQL[] = [eq(matters.practiceId, practiceId)];
  if (scope.clientId) conditions.push(eq(matters.clientId, scope.clientId));
  if (scope.clientIds !== undefined) {
    conditions.push(scope.clientIds.length > 0 ? inArray(matters.clientId, [...scope.clientIds]) : sql`false`);
  }
  if (scope.matterIds !== undefined) {
    conditions.push(scope.matterIds.length > 0 ? inArray(matters.id, [...scope.matterIds]) : sql`false`);
  }
  if (scope.activeOnly) conditions.push(eq(matters.status, "active"));
  return conditions;
}

/** True when a list in the scope is empty, so the read can answer no rows without asking the database. */
function scopeIsEmpty(scope: MatterScope): boolean {
  return scope.clientIds?.length === 0 || scope.matterIds?.length === 0;
}

/**
 * The steps of a chain, as a second reference to `actions` for the chain-length subquery. Interpolated in raw SQL an
 * alias renders as its bare name, so the subquery names the table and the alias itself (`actions as chain_steps`).
 */
const chainSteps = alias(actions, "chain_steps");

/**
 * Chain length of the step in the current row of `actions` (SPEC §4.11): the greater of the number of steps in its
 * chain (done and open) and the highest position in it; null for a standalone step. A correlated subquery evaluated
 * inside the one statement, scoped by practice_id, so it adds no round trip. Shared with Σήμερα; every read that needs
 * the length uses this function, never its own copy of the subquery.
 *
 * The subquery also correlates on `matter_id`: a chain belongs to exactly one matter (`chains.matter_id`), and every
 * write puts a chain's steps on that matter, so the result is the same, but it lets PostgreSQL reach the chain's steps
 * through `actions_matter_chain_position_idx` (matter_id, chain_id, position). Without it no index starts with
 * `chain_id` and the subquery scans `actions` once per candidate row (quadratic in the size of the practice).
 */
export function chainLengthSql(practiceId: string): SQL<number | null> {
  return sql<number | null>`case when ${actions.chainId} is null then null else (
    select greatest(count(*), coalesce(max(${chainSteps.position}), 0))::int
    from ${actions} as ${sql.identifier("chain_steps")}
    where ${chainSteps.matterId} = ${actions.matterId}
      and ${chainSteps.chainId} = ${actions.chainId}
      and ${chainSteps.practiceId} = ${practiceId}
  ) end`;
}

/** `HH:mm` of a Postgres `time` value (`HH:mm:ss`). */
const hhmm = (value: string | null): string | null => (value === null ? null : value.slice(0, 5));

const stepColumns = {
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
};

/** The columns of a next step (`StepSummaryRow`): the step, its matter's code, its owner, chain position and length. */
function stepSummaryColumns(practiceId: string) {
  return {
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
  };
}

/** The candidates of a next step: open dated steps of active matters in scope, every join scoped by practice_id. */
function nextStepConditions(practiceId: string, scope: MatterScope): SQL | undefined {
  return and(
    eq(actions.practiceId, practiceId),
    eq(actions.status, "open"),
    isNotNull(actions.dueOn),
    ...scopeConditions(practiceId, { ...scope, activeOnly: true }),
  );
}

export const mattersRepo = {
  /** One matter of the practice (active or archived), or null. */
  async getById(db: Db | Tx, practiceId: string, matterId: string): Promise<MatterRow | null> {
    const rows = await (db as Db)
      .select()
      .from(matters)
      .where(and(eq(matters.practiceId, practiceId), eq(matters.id, matterId)))
      .limit(1);
    return rows[0] ?? null;
  },

  /**
   * The matter, when it exists in the practice and is active: the guard of every write on a matter (SPEC §4.6).
   * Unknown or of another practice: 404 `not-found`. Archived: 409 `matter.archived`.
   */
  async assertActive(db: Db | Tx, practiceId: string, matterId: string): Promise<MatterRow> {
    const matter = await mattersRepo.getById(db, practiceId, matterId);
    if (!matter) throw problem(404, PROBLEM_CODES.notFound);
    if (matter.status !== "active") throw problem(409, PROBLEM_CODES.matterArchived);
    return matter;
  },

  /** The matter with its category, template and client, for the matter page; null when not in the practice. */
  async getPageHeader(db: Db | Tx, practiceId: string, matterId: string) {
    const rows = await (db as Db)
      .select({
        matter: matters,
        categoryName: categories.name,
        templateName: templates.name,
        client: {
          id: clients.id,
          name: clients.name,
          shortName: clients.shortName,
          dropboxRef: clients.dropboxRef,
        },
      })
      .from(matters)
      .innerJoin(clients, and(eq(clients.id, matters.clientId), eq(clients.practiceId, matters.practiceId)))
      .innerJoin(categories, and(eq(categories.id, matters.categoryId), eq(categories.practiceId, matters.practiceId)))
      .leftJoin(templates, and(eq(templates.id, matters.templateId), eq(templates.practiceId, matters.practiceId)))
      .where(and(eq(matters.practiceId, practiceId), eq(matters.id, matterId)))
      .limit(1);
    return rows[0] ?? null;
  },

  /** The lead and the people listed on the matter (users and external associates, active or not). */
  async listPeople(db: Db | Tx, practiceId: string, matterId: string, leadPersonId: string): Promise<MatterPersonRow[]> {
    const listed = (db as Db)
      .select({ id: matterPeople.personId })
      .from(matterPeople)
      .where(and(eq(matterPeople.practiceId, practiceId), eq(matterPeople.matterId, matterId)));
    return (db as Db)
      .select({
        id: people.id,
        fullName: people.fullName,
        initials: people.initials,
        kind: people.kind,
        active: people.active,
        roleTitle: people.roleTitle,
      })
      .from(people)
      .where(and(eq(people.practiceId, practiceId), or(eq(people.id, leadPersonId), inArray(people.id, listed))));
  },

  /** Named dates of the matter, in the order of the template's named dates (labels without one last, by label). */
  async listAnchorDates(
    db: Db | Tx,
    practiceId: string,
    matterId: string,
    templateId: string | null,
  ): Promise<AnchorDateRow[]> {
    const anchorJoin = templateId
      ? and(
          eq(templateAnchors.practiceId, practiceId),
          eq(templateAnchors.templateId, templateId),
          eq(templateAnchors.label, matterAnchorDates.label),
        )
      : sql`false`;
    return (db as Db)
      .select({ label: matterAnchorDates.label, valueOn: matterAnchorDates.valueOn })
      .from(matterAnchorDates)
      .leftJoin(templateAnchors, anchorJoin)
      .where(and(eq(matterAnchorDates.practiceId, practiceId), eq(matterAnchorDates.matterId, matterId)))
      .orderBy(sql`${templateAnchors.sortOrder} asc nulls last`, asc(matterAnchorDates.label));
  },

  async listChains(db: Db | Tx, practiceId: string, matterId: string): Promise<ChainRow[]> {
    return (db as Db)
      .select({
        id: chains.id,
        matterId: chains.matterId,
        name: chains.name,
        templateId: chains.templateId,
        version: chains.version,
      })
      .from(chains)
      .where(and(eq(chains.practiceId, practiceId), eq(chains.matterId, matterId)))
      .orderBy(asc(chains.createdAt), asc(chains.id));
  },

  /** Every step of the matter (chained and standalone, open and done); the service orders them. */
  async listSteps(db: Db | Tx, practiceId: string, matterId: string): Promise<StepRow[]> {
    return (db as Db)
      .select(stepColumns)
      .from(actions)
      .where(and(eq(actions.practiceId, practiceId), eq(actions.matterId, matterId)));
  },

  /** Time on the matter: billable and non-billable minutes, the billable amount (SPEC §4.3) and the entry count. */
  async timeTotals(db: Db | Tx, practiceId: string, matterId: string): Promise<MatterTimeRow> {
    const rows = await (db as Db)
      .select({
        billableMinutes: sql<number>`coalesce(sum(${events.minutes}) filter (where ${events.billable}), 0)::int`,
        nonBillableMinutes: sql<number>`coalesce(sum(${events.minutes}) filter (where not ${events.billable}), 0)::int`,
        // round_half_up(minutes × rate / 60) per entry, summed: integer division of non-negative values.
        billableAmountCents: sql<string>`coalesce(sum((${events.minutes}::bigint * ${events.rateCents} + 30) / 60) filter (where ${events.billable}), 0)::text`,
        eventCount: sql<number>`count(*)::int`,
      })
      .from(events)
      .where(and(eq(events.practiceId, practiceId), eq(events.matterId, matterId)));
    const row = rows[0];
    return {
      billableMinutes: row?.billableMinutes ?? 0,
      nonBillableMinutes: row?.nonBillableMinutes ?? 0,
      billableAmountCents: Number(row?.billableAmountCents ?? 0),
      eventCount: row?.eventCount ?? 0,
    };
  },

  /** Active matters with client and category, for the register (the service filters and groups). */
  async listActiveForRegister(db: Db | Tx, practiceId: string): Promise<RegisterMatterRow[]> {
    return (db as Db)
      .select({
        id: matters.id,
        code: matters.code,
        year: matters.year,
        seq: matters.seq,
        title: matters.title,
        clientId: matters.clientId,
        clientName: clients.name,
        clientShortName: clients.shortName,
        categoryId: matters.categoryId,
        categoryName: categories.name,
        leadPersonId: matters.leadPersonId,
        openedOn: matters.openedOn,
      })
      .from(matters)
      .innerJoin(clients, and(eq(clients.id, matters.clientId), eq(clients.practiceId, matters.practiceId)))
      .innerJoin(categories, and(eq(categories.id, matters.categoryId), eq(categories.practiceId, matters.practiceId)))
      .where(and(eq(matters.practiceId, practiceId), eq(matters.status, "active")));
  },

  /** Every client with its active and archived matter counts (the register's groups and closing line), by id. */
  async listClientsWithCounts(db: Db | Tx, practiceId: string): Promise<RegisterClientRow[]> {
    return (db as Db)
      .select({
        id: clients.id,
        name: clients.name,
        shortName: clients.shortName,
        type: clients.type,
        city: clients.city,
        nameSearch: clients.nameSearch,
        activeCount: sql<number>`(count(${matters.id}) filter (where ${matters.status} = 'active'))::int`,
        archivedCount: sql<number>`(count(${matters.id}) filter (where ${matters.status} = 'archived'))::int`,
      })
      .from(clients)
      .leftJoin(matters, and(eq(matters.clientId, clients.id), eq(matters.practiceId, clients.practiceId)))
      .where(eq(clients.practiceId, practiceId))
      .groupBy(clients.id)
      // The name order is applied by the service (compareNamesGreekFirst), never by the database collation.
      .orderBy(asc(clients.id));
  },

  /**
   * Date, kind and author of the latest entry of each matter in scope (matters without entries are absent), by the
   * same order as {@link mattersRepo.lastEvents}: newest date, then latest start time (untimed after timed), then
   * newest creation. Without the note, for the register lines.
   */
  async lastEventHeads(db: Db | Tx, practiceId: string, scope: MatterScope): Promise<RegisterLastEventRow[]> {
    return (db as Db)
      .selectDistinctOn([events.matterId], {
        matterId: events.matterId,
        occurredOn: events.occurredOn,
        kind: events.kind,
        authorName: people.fullName,
        authorInitials: people.initials,
      })
      .from(events)
      .innerJoin(matters, and(eq(matters.id, events.matterId), eq(matters.practiceId, events.practiceId)))
      .innerJoin(people, and(eq(people.id, events.authorPersonId), eq(people.practiceId, events.practiceId)))
      .where(and(eq(events.practiceId, practiceId), ...scopeConditions(practiceId, scope)))
      .orderBy(
        events.matterId,
        desc(events.occurredOn),
        sql`${events.startTime} desc nulls last`,
        desc(events.createdAt),
        desc(events.id),
      );
  },

  /**
   * The latest entry of each matter in scope: newest date, then the latest start time (an entry without time after
   * the timed ones of its day), then the newest creation.
   */
  async lastEvents(db: Db | Tx, practiceId: string, scope: MatterScope): Promise<EventSummaryRow[]> {
    const rows = await (db as Db)
      .selectDistinctOn([events.matterId], {
        id: events.id,
        matterId: events.matterId,
        matterCode: matters.code,
        clientId: matters.clientId,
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
      .innerJoin(people, and(eq(people.id, events.authorPersonId), eq(people.practiceId, events.practiceId)))
      .where(and(eq(events.practiceId, practiceId), ...scopeConditions(practiceId, scope)))
      .orderBy(
        events.matterId,
        desc(events.occurredOn),
        sql`${events.startTime} desc nulls last`,
        desc(events.createdAt),
        desc(events.id),
      );
    return rows.map((r) => ({ ...r, startTime: hhmm(r.startTime), endTime: hhmm(r.endTime) }));
  },

  /**
   * The next step of each active matter in scope: its earliest open step with a due date (by date, then chain
   * position, then creation). Archived matters have none. Each row carries the step's chain position and the chain
   * length of SPEC §4.11 (both null for a standalone step). Consumed by the register, the client card and the lookup.
   */
  async nextSteps(db: Db | Tx, practiceId: string, scope: MatterScope): Promise<StepSummaryRow[]> {
    if (scopeIsEmpty(scope)) return [];
    return (db as Db)
      .selectDistinctOn([actions.matterId], stepSummaryColumns(practiceId))
      .from(actions)
      .innerJoin(matters, and(eq(matters.id, actions.matterId), eq(matters.practiceId, actions.practiceId)))
      .innerJoin(people, and(eq(people.id, actions.ownerPersonId), eq(people.practiceId, actions.practiceId)))
      .where(nextStepConditions(practiceId, scope))
      .orderBy(
        actions.matterId,
        asc(actions.dueOn),
        sql`${actions.position} asc nulls last`,
        asc(actions.createdAt),
        asc(actions.id),
      );
  },

  /**
   * The next step of each of the given clients (SPEC §4.7, the lookup's client rows): the earliest open dated step
   * among the client's active matters, by due date, then matter code (year, number, code text), then, inside one
   * matter, the order of {@link mattersRepo.nextSteps} (chain position, creation, id), so a client's step is the next
   * step of one of its matters and the same on every run. One statement for all the clients, with its own LIMIT; a
   * client without such a step (no matter, only archived matters, only undated or done steps) is absent.
   */
  async clientNextSteps(
    db: Db | Tx,
    practiceId: string,
    clientIds: readonly string[],
  ): Promise<Array<StepSummaryRow & { clientId: string }>> {
    if (clientIds.length === 0) return [];
    return (db as Db)
      .selectDistinctOn([matters.clientId], { clientId: matters.clientId, ...stepSummaryColumns(practiceId) })
      .from(actions)
      .innerJoin(matters, and(eq(matters.id, actions.matterId), eq(matters.practiceId, actions.practiceId)))
      .innerJoin(people, and(eq(people.id, actions.ownerPersonId), eq(people.practiceId, actions.practiceId)))
      .where(nextStepConditions(practiceId, { clientIds }))
      .orderBy(
        matters.clientId,
        asc(actions.dueOn),
        asc(matters.year),
        asc(matters.seq),
        sql`${matters.code} collate "C" asc`,
        sql`${actions.position} asc nulls last`,
        asc(actions.createdAt),
        asc(actions.id),
      )
      .limit(clientIds.length);
  },

  /**
   * Every matter of one client with its category name and the full name of its lead, active or not (the client card's
   * folder cards and archive ledger).
   */
  async listForClient(db: Db | Tx, practiceId: string, clientId: string): Promise<ClientMatterRow[]> {
    return (db as Db)
      .select({
        id: matters.id,
        code: matters.code,
        year: matters.year,
        seq: matters.seq,
        title: matters.title,
        status: matters.status,
        categoryId: matters.categoryId,
        categoryName: categories.name,
        leadPersonId: matters.leadPersonId,
        leadName: people.fullName,
        openedOn: matters.openedOn,
        closedOn: matters.closedOn,
      })
      .from(matters)
      .innerJoin(categories, and(eq(categories.id, matters.categoryId), eq(categories.practiceId, matters.practiceId)))
      .innerJoin(people, and(eq(people.id, matters.leadPersonId), eq(people.practiceId, matters.practiceId)))
      .where(and(eq(matters.practiceId, practiceId), eq(matters.clientId, clientId)));
  },
};
