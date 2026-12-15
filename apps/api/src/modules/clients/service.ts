// Client read models, framework-free (SPEC §4.7, §5, S-WEB-7): the client list and the client card. The card's folder
// cards quote the latest note as an excerpt cut between characters (`excerpt`), never mid-surrogate.
import type { Client, ClientCardResponse, ClientListResponse, ClientMatterSummary } from "@nomodesk/shared";
import {
  compareEventsNewestFirst,
  compareStepsEarliestFirst,
  compareUrgency,
  toEventSummary,
  sortClientsByName,
  toStepSummary,
  type ClientMatterRow,
  type EventSummaryRow,
  type RegisterClientRow,
  type StepSummaryRow,
} from "../matters/service.js";

export interface ClientFields {
  id: string;
  name: string;
  shortName: string | null;
  type: Client["type"];
  taxId: string | null;
  city: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  dropboxRef: string | null;
  clientSince: number | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Defined with the matters read model, whose repo reads it; re-exported for the callers of the client card. */
export type { ClientMatterRow } from "../matters/service.js";

export function toClient(row: ClientFields): Client {
  return {
    id: row.id,
    name: row.name,
    shortName: row.shortName,
    type: row.type,
    taxId: row.taxId,
    city: row.city,
    contactName: row.contactName,
    phone: row.phone,
    email: row.email,
    dropboxRef: row.dropboxRef,
    clientSince: row.clientSince,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Every client of the practice in name order (Greek before Latin, SPEC §4.11; ties by id), with matter counts. */
export function buildClientList(rows: readonly RegisterClientRow[]): ClientListResponse {
  return {
    clients: sortClientsByName(rows).map((c) => ({
      id: c.id,
      name: c.name,
      shortName: c.shortName,
      type: c.type,
      city: c.city,
      activeMatterCount: c.activeCount,
      archivedMatterCount: c.archivedCount,
    })),
  };
}

export interface ClientCardInput {
  /** The Athens civil date of the business clock, from the route handler (SPEC §2.5). */
  businessDate: string;
  client: ClientFields;
  matters: readonly ClientMatterRow[];
  /** The latest entry of each of the client's matters. */
  lastEvents: readonly EventSummaryRow[];
  /** The next step of each of the client's active matters. */
  nextSteps: readonly StepSummaryRow[];
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The client card for the business date (SPEC §4.11): active matters urgent first (overdue next step, oldest due date
 * first, then due on the business date, then the rest), ties by newest opening date and then code descending; archived
 * matters newest closing first. Each matter carries its lead's name, its latest entry (note excerpt) and, when active,
 * its next step with chain position and length; the card carries the client's latest entry and earliest next step over
 * all of them. A client with no matter gets empty lists and nulls (the empty card).
 */
export function buildClientCard(input: ClientCardInput): ClientCardResponse {
  const { client } = input;
  const ref = { name: client.name, shortName: client.shortName };
  const lastByMatter = new Map(input.lastEvents.map((e) => [e.matterId, e]));
  const nextByMatter = new Map(input.nextSteps.map((s) => [s.matterId, s]));

  const summary = (m: ClientMatterRow): ClientMatterSummary => {
    const last = lastByMatter.get(m.id);
    const next = m.status === "active" ? nextByMatter.get(m.id) : undefined;
    return {
      id: m.id,
      code: m.code,
      title: m.title,
      status: m.status,
      categoryId: m.categoryId,
      categoryName: m.categoryName,
      leadPersonId: m.leadPersonId,
      leadName: m.leadName,
      openedOn: m.openedOn,
      closedOn: m.closedOn,
      lastEvent: last ? toEventSummary(last, ref, { noteExcerpt: true }) : null,
      nextStep: next ? toStepSummary(next) : null,
    };
  };

  const dueOf = (m: ClientMatterRow): string | null => nextByMatter.get(m.id)?.dueOn ?? null;
  const active = input.matters
    .filter((m) => m.status === "active")
    .sort(
      (a, b) =>
        compareUrgency({ nextDueOn: dueOf(a) }, { nextDueOn: dueOf(b) }, input.businessDate) ||
        cmp(b.openedOn, a.openedOn) ||
        b.year - a.year ||
        b.seq - a.seq,
    );
  const archived = input.matters
    .filter((m) => m.status === "archived")
    .sort((a, b) => cmp(b.closedOn ?? "", a.closedOn ?? "") || b.year - a.year || b.seq - a.seq);

  const activeIds = new Set(active.map((m) => m.id));
  const matterIds = new Set(input.matters.map((m) => m.id));
  const latest = input.lastEvents.filter((e) => matterIds.has(e.matterId)).sort(compareEventsNewestFirst)[0];
  const earliest = input.nextSteps.filter((s) => activeIds.has(s.matterId)).sort(compareStepsEarliestFirst)[0];

  return {
    businessDate: input.businessDate,
    client: toClient(client),
    activeMatters: active.map(summary),
    archivedMatters: archived.map(summary),
    lastEvent: latest ? toEventSummary(latest, ref, { noteExcerpt: true }) : null,
    nextStep: earliest ? toStepSummary(earliest) : null,
  };
}
