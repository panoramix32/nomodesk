// Data access of matter writes (SPEC §3, §4.4, §4.5). Every query is scoped by practice_id. The read model of matters
// (modules/matters) is imported, never changed here.
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { actions, clients, matterAnchorDates, matterCounters, matterPeople, matters } from "../../db/schema/index.js";
import type { MatterRow } from "../matters/repo.js";
import type { AnchoredStep, MatterPatch } from "./service.js";

export interface NewMatter {
  practiceId: string;
  clientId: string;
  code: string;
  year: number;
  seq: number;
  categoryId: string;
  templateId: string | null;
  title: string;
  titleSearch: string;
  leadPersonId: string;
  counterparty: string | null;
  dropboxRef: string | null;
  openedOn: string;
  createdBy: string;
}

export const mattersWriteRepo = {
  /**
   * The client of a matter being opened, its row share-locked until the transaction ends; null when not in the
   * practice. `matters.client_id` is ON DELETE RESTRICT: without this lock a client deletion running at the same moment
   * would meet the new matter at its own DELETE and fail. The deletion takes the client row `for update` first, so the
   * two queue: an open that comes second finds no client (404), a deletion that comes second sees the new matter. Two
   * opens, an open and an invoice (finance also share-locks the client) never wait for each other.
   */
  async lockClientShared(tx: Db | Tx, practiceId: string, clientId: string): Promise<{ id: string } | null> {
    const rows = await (tx as Db)
      .select({ id: clients.id })
      .from(clients)
      .where(and(eq(clients.practiceId, practiceId), eq(clients.id, clientId)))
      .limit(1)
      .for("share");
    return rows[0] ?? null;
  },

  /** The number the next matter of the year would get, without reserving it (`GET /matters/next-code`). */
  async peekSeq(db: Db | Tx, practiceId: string, year: number): Promise<number> {
    const rows = await (db as Db)
      .select({ lastSeq: matterCounters.lastSeq })
      .from(matterCounters)
      .where(and(eq(matterCounters.practiceId, practiceId), eq(matterCounters.year, year)))
      .limit(1);
    return (rows[0]?.lastSeq ?? 0) + 1;
  },

  /**
   * Takes the next number of the year (SPEC §4.5) in one statement: the first matter of a year inserts the counter row,
   * any later one (or a concurrent first one, which meets the primary key) increments it. Either way the counter row is
   * locked until the transaction ends, so concurrent opens queue on it and get consecutive numbers, and a rolled-back
   * open gives its number back (no gap, no duplicate).
   */
  async allocateSeq(tx: Db | Tx, practiceId: string, year: number): Promise<number> {
    const rows = await (tx as Db)
      .insert(matterCounters)
      .values({ practiceId, year, lastSeq: 1 })
      .onConflictDoUpdate({
        target: [matterCounters.practiceId, matterCounters.year],
        set: { lastSeq: sql`${matterCounters.lastSeq} + 1` },
      })
      .returning({ lastSeq: matterCounters.lastSeq });
    const row = rows[0];
    if (!row) throw new Error("matter counter upsert returned no row");
    return row.lastSeq;
  },

  async insert(tx: Db | Tx, input: NewMatter): Promise<MatterRow> {
    const rows = await (tx as Db).insert(matters).values(input).returning();
    const row = rows[0];
    if (!row) throw new Error("matter insert returned no row");
    return row;
  },

  /**
   * The matter, its row locked `for update` until the transaction ends: archive, reopen, edit and named dates. It
   * conflicts with the share lock every write on the matter's content takes first, so nothing is written to a matter
   * while it changes state. Null when the matter is not in the practice.
   */
  async lockForUpdate(tx: Db | Tx, practiceId: string, matterId: string): Promise<MatterRow | null> {
    const rows = await (tx as Db)
      .select()
      .from(matters)
      .where(and(eq(matters.practiceId, practiceId), eq(matters.id, matterId)))
      .limit(1)
      .for("update");
    return rows[0] ?? null;
  },

  async update(
    tx: Db | Tx,
    practiceId: string,
    matterId: string,
    patch: MatterPatch & { titleSearch?: string; status?: "active" | "archived"; closedOn?: string | null },
  ): Promise<void> {
    await (tx as Db)
      .update(matters)
      .set({ ...patch, updatedAt: sql`now()` })
      .where(and(eq(matters.practiceId, practiceId), eq(matters.id, matterId)));
  },

  /** Open steps of the matter (chained and standalone): an archive needs none. */
  async countOpenSteps(tx: Db | Tx, practiceId: string, matterId: string): Promise<number> {
    const rows = await (tx as Db)
      .select({ n: sql<number>`count(*)::int` })
      .from(actions)
      .where(and(eq(actions.practiceId, practiceId), eq(actions.matterId, matterId), eq(actions.status, "open")));
    return rows[0]?.n ?? 0;
  },

  async listPeopleIds(tx: Db | Tx, practiceId: string, matterId: string): Promise<string[]> {
    const rows = await (tx as Db)
      .select({ personId: matterPeople.personId })
      .from(matterPeople)
      .where(and(eq(matterPeople.practiceId, practiceId), eq(matterPeople.matterId, matterId)));
    return rows.map((r) => r.personId);
  },

  /** Adds people to the matter (already listed ones are left as they are). */
  async addPeople(tx: Db | Tx, practiceId: string, matterId: string, personIds: readonly string[]): Promise<void> {
    if (personIds.length === 0) return;
    await (tx as Db)
      .insert(matterPeople)
      .values(personIds.map((personId) => ({ practiceId, matterId, personId })))
      .onConflictDoNothing();
  },

  /** Makes the matter's people exactly `personIds`. */
  async replacePeople(tx: Db | Tx, practiceId: string, matterId: string, personIds: readonly string[]): Promise<void> {
    const keep = [...personIds];
    await (tx as Db)
      .delete(matterPeople)
      .where(
        and(
          eq(matterPeople.practiceId, practiceId),
          eq(matterPeople.matterId, matterId),
          ...(keep.length > 0 ? [notInArray(matterPeople.personId, keep)] : []),
        ),
      );
    await mattersWriteRepo.addPeople(tx, practiceId, matterId, keep);
  },

  async insertAnchorDates(
    tx: Db | Tx,
    practiceId: string,
    matterId: string,
    rows: ReadonlyArray<{ label: string; valueOn: string | null }>,
  ): Promise<void> {
    if (rows.length === 0) return;
    await (tx as Db)
      .insert(matterAnchorDates)
      .values(rows.map((r) => ({ practiceId, matterId, label: r.label, valueOn: r.valueOn })));
  },

  /** The stored named dates of the matter by label. */
  async anchorDatesOf(tx: Db | Tx, practiceId: string, matterId: string): Promise<Map<string, string | null>> {
    const rows = await (tx as Db)
      .select({ label: matterAnchorDates.label, valueOn: matterAnchorDates.valueOn })
      .from(matterAnchorDates)
      .where(and(eq(matterAnchorDates.practiceId, practiceId), eq(matterAnchorDates.matterId, matterId)));
    return new Map(rows.map((r) => [r.label, r.valueOn]));
  },

  /** Sets one named date of the matter (inserts the label when the matter does not have it yet). */
  async upsertAnchorDate(tx: Db | Tx, practiceId: string, matterId: string, label: string, valueOn: string | null): Promise<void> {
    await (tx as Db)
      .insert(matterAnchorDates)
      .values({ practiceId, matterId, label, valueOn })
      .onConflictDoUpdate({
        target: [matterAnchorDates.matterId, matterAnchorDates.label],
        set: { valueOn },
        setWhere: eq(matterAnchorDates.practiceId, practiceId),
      });
  },

  /** Steps of the matter anchored to one of `labels`, their rows locked: the candidates of a recomputation. */
  async lockAnchoredSteps(tx: Db | Tx, practiceId: string, matterId: string, labels: readonly string[]): Promise<Array<AnchoredStep & { chainId: string | null }>> {
    if (labels.length === 0) return [];
    return (tx as Db)
      .select({
        id: actions.id,
        chainId: actions.chainId,
        status: actions.status,
        dueSource: actions.dueSource,
        anchorLabel: actions.anchorLabel,
        offsetValue: actions.offsetValue,
        offsetUnit: actions.offsetUnit,
        isDeadline: actions.isDeadline,
        dueOn: actions.dueOn,
      })
      .from(actions)
      .where(and(eq(actions.practiceId, practiceId), eq(actions.matterId, matterId), inArray(actions.anchorLabel, [...labels])))
      .orderBy(actions.id)
      .for("update");
  },

  /** A recomputed date of a template step (its source stays `template`). */
  async setStepDue(tx: Db | Tx, practiceId: string, matterId: string, actionId: string, dueOn: string | null): Promise<void> {
    await (tx as Db)
      .update(actions)
      .set({ dueOn, updatedAt: sql`now()` })
      .where(and(eq(actions.practiceId, practiceId), eq(actions.matterId, matterId), eq(actions.id, actionId)));
  },
};
