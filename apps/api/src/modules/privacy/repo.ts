// Data access of the privacy module (SPEC §11.2): the reads of a client export and the row work of a client deletion
// that no other module owns. Every query is scoped by practice_id; a client of another practice is never found.
// Invoices and payments go through `financeRepo`, attachments through `attachmentsService`, audit rows through
// `auditRepo`; this file reads and deletes only clients, matters and what hangs on matters.
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import {
  actions,
  categories,
  chains,
  clients,
  eventLinks,
  events,
  invoices,
  matterAnchorDates,
  matterPeople,
  matters,
  payments,
  people,
} from "../../db/schema/index.js";

export type ClientExportRow = typeof clients.$inferSelect;
export type MatterExportRow = typeof matters.$inferSelect & { categoryName: string | null };
export type StepExportRow = typeof actions.$inferSelect;
export type ChainExportRow = typeof chains.$inferSelect;
export type EventExportRow = typeof events.$inferSelect;
export type LinkExportRow = typeof eventLinks.$inferSelect;
export type AnchorDateExportRow = typeof matterAnchorDates.$inferSelect;
export interface MatterPersonRow {
  matterId: string;
  personId: string;
}
export interface PersonExportRow {
  id: string;
  kind: "user" | "external";
  fullName: string;
  initials: string;
  roleTitle: string | null;
}

/** The rows a client deletion removes, counted under the client lock (the audit row carries these numbers). */
export interface ClientRowCounts {
  matterCount: number;
  stepCount: number;
  eventCount: number;
  linkCount: number;
}

const n = (value: unknown): number => Number(value ?? 0);

export const privacyRepo = {
  /**
   * The client row locked `for update` until the transaction ends; null when the practice has no such client. This is
   * the first lock of a client deletion: `openMatter` and `recordInvoice` take the same row `for share` before they
   * insert a row that references it, and an attachment insert takes `for key share` through its foreign key, so each
   * of them either finished before this lock was granted (and its rows are deleted with the client) or waits for the
   * deletion and then finds no client.
   */
  async lockClientForUpdate(tx: Tx, practiceId: string, clientId: string): Promise<{ id: string; name: string } | null> {
    const rows = await tx
      .select({ id: clients.id, name: clients.name })
      .from(clients)
      .where(and(eq(clients.practiceId, practiceId), eq(clients.id, clientId)))
      .for("update");
    return rows[0] ?? null;
  },

  async countClientRows(tx: Db | Tx, practiceId: string, clientId: string): Promise<ClientRowCounts> {
    const result = await (tx as Db).execute(sql`
      with m as (select id from ${matters} where practice_id = ${practiceId} and client_id = ${clientId}),
           e as (select id from ${events} where practice_id = ${practiceId} and matter_id in (select id from m))
      select (select count(*) from m) as matters,
             (select count(*) from ${actions} where practice_id = ${practiceId} and matter_id in (select id from m)) as steps,
             (select count(*) from e) as events,
             (select count(*) from ${eventLinks} where event_id in (select id from e)) as links`);
    const row = (result.rows[0] ?? {}) as Record<string, unknown>;
    return { matterCount: n(row.matters), stepCount: n(row.steps), eventCount: n(row.events), linkCount: n(row.links) };
  },

  /**
   * Locks the client's invoices `for update` in id order (the order `financeRepo.deleteForClient` uses, so its own lock
   * is then a no-op) and counts their payments: a payment being recorded on one of them finishes first or waits and then
   * finds no invoice, so the count is the number of payments the deletion removes.
   */
  async lockInvoicesAndCountPayments(tx: Tx, practiceId: string, clientId: string): Promise<number> {
    const locked = await tx
      .select({ id: invoices.id })
      .from(invoices)
      .where(and(eq(invoices.practiceId, practiceId), eq(invoices.clientId, clientId)))
      .orderBy(asc(invoices.id))
      .for("update");
    if (locked.length === 0) return 0;
    const rows = await tx
      .select({ count: sql<string>`count(*)` })
      .from(payments)
      .where(and(eq(payments.practiceId, practiceId), inArray(payments.invoiceId, locked.map((r) => r.id))));
    return n(rows[0]?.count);
  },

  /** The ids of every entry of the client's matters, in id order (the event delete hooks run once per entry). */
  async eventIdsOfClient(tx: Db | Tx, practiceId: string, clientId: string): Promise<string[]> {
    const rows = await (tx as Db)
      .select({ id: events.id })
      .from(events)
      .innerJoin(matters, and(eq(matters.id, events.matterId), eq(matters.practiceId, events.practiceId)))
      .where(and(eq(events.practiceId, practiceId), eq(matters.clientId, clientId)))
      .orderBy(asc(events.id));
    return rows.map((r) => r.id);
  },

  /**
   * Deletes the client's matters; their people, named dates, chains, steps, entries and links go with them by cascade
   * (SPEC §3). Attachments and invoices are removed before this by their own modules. Returns how many matters went.
   */
  async deleteMatters(tx: Tx, practiceId: string, clientId: string): Promise<number> {
    const rows = await tx
      .delete(matters)
      .where(and(eq(matters.practiceId, practiceId), eq(matters.clientId, clientId)))
      .returning({ id: matters.id });
    return rows.length;
  },

  /** Deletes the client row itself (the last row of a deletion; nothing references it any more). */
  async deleteClient(tx: Tx, practiceId: string, clientId: string): Promise<number> {
    const rows = await tx
      .delete(clients)
      .where(and(eq(clients.practiceId, practiceId), eq(clients.id, clientId)))
      .returning({ id: clients.id });
    return rows.length;
  },

  // --- export reads ---------------------------------------------------------------------------------------------------

  async client(db: Db | Tx, practiceId: string, clientId: string): Promise<ClientExportRow | null> {
    const rows = await (db as Db)
      .select()
      .from(clients)
      .where(and(eq(clients.practiceId, practiceId), eq(clients.id, clientId)))
      .limit(1);
    return rows[0] ?? null;
  },

  async matters(db: Db | Tx, practiceId: string, clientId: string): Promise<MatterExportRow[]> {
    const rows = await (db as Db)
      .select({ matter: matters, categoryName: categories.name })
      .from(matters)
      .leftJoin(categories, and(eq(categories.id, matters.categoryId), eq(categories.practiceId, matters.practiceId)))
      .where(and(eq(matters.practiceId, practiceId), eq(matters.clientId, clientId)))
      .orderBy(asc(matters.code), asc(matters.id));
    return rows.map((r) => ({ ...r.matter, categoryName: r.categoryName }));
  },

  async matterPeople(db: Db | Tx, practiceId: string, matterIds: readonly string[]): Promise<MatterPersonRow[]> {
    if (matterIds.length === 0) return [];
    return (db as Db)
      .select({ matterId: matterPeople.matterId, personId: matterPeople.personId })
      .from(matterPeople)
      .where(and(eq(matterPeople.practiceId, practiceId), inArray(matterPeople.matterId, [...matterIds])))
      .orderBy(asc(matterPeople.matterId), asc(matterPeople.personId));
  },

  async anchorDates(db: Db | Tx, practiceId: string, matterIds: readonly string[]): Promise<AnchorDateExportRow[]> {
    if (matterIds.length === 0) return [];
    return (db as Db)
      .select()
      .from(matterAnchorDates)
      .where(and(eq(matterAnchorDates.practiceId, practiceId), inArray(matterAnchorDates.matterId, [...matterIds])))
      .orderBy(asc(matterAnchorDates.matterId), asc(matterAnchorDates.label));
  },

  async chains(db: Db | Tx, practiceId: string, matterIds: readonly string[]): Promise<ChainExportRow[]> {
    if (matterIds.length === 0) return [];
    return (db as Db)
      .select()
      .from(chains)
      .where(and(eq(chains.practiceId, practiceId), inArray(chains.matterId, [...matterIds])))
      .orderBy(asc(chains.matterId), asc(chains.createdAt), asc(chains.id));
  },

  async steps(db: Db | Tx, practiceId: string, matterIds: readonly string[]): Promise<StepExportRow[]> {
    if (matterIds.length === 0) return [];
    return (db as Db)
      .select()
      .from(actions)
      .where(and(eq(actions.practiceId, practiceId), inArray(actions.matterId, [...matterIds])))
      .orderBy(
        asc(actions.matterId),
        sql`${actions.chainId} nulls last`,
        sql`${actions.position} nulls last`,
        sql`${actions.dueOn} nulls last`,
        asc(actions.id),
      );
  },

  async events(db: Db | Tx, practiceId: string, matterIds: readonly string[]): Promise<EventExportRow[]> {
    if (matterIds.length === 0) return [];
    return (db as Db)
      .select()
      .from(events)
      .where(and(eq(events.practiceId, practiceId), inArray(events.matterId, [...matterIds])))
      .orderBy(asc(events.matterId), asc(events.occurredOn), sql`${events.startTime} nulls first`, asc(events.id));
  },

  /** The links of the given entries in their saved order (`position`, then id; T-34). */
  async links(db: Db | Tx, practiceId: string, eventIds: readonly string[]): Promise<LinkExportRow[]> {
    if (eventIds.length === 0) return [];
    return (db as Db)
      .select()
      .from(eventLinks)
      .where(and(eq(eventLinks.practiceId, practiceId), inArray(eventLinks.eventId, [...eventIds])))
      .orderBy(asc(eventLinks.eventId), asc(eventLinks.position), asc(eventLinks.id));
  },

  /** Name, initials, role and kind of the given people of the practice (no e-mail: the export concerns the client). */
  async people(db: Db | Tx, practiceId: string, personIds: readonly string[]): Promise<PersonExportRow[]> {
    if (personIds.length === 0) return [];
    return (db as Db)
      .select({
        id: people.id,
        kind: people.kind,
        fullName: people.fullName,
        initials: people.initials,
        roleTitle: people.roleTitle,
      })
      .from(people)
      .where(and(eq(people.practiceId, practiceId), inArray(people.id, [...personIds])))
      .orderBy(asc(people.id));
  },
};
