// Read models of matters, framework-free (SPEC §4.4, §4.7, §5): the register (Φάκελοι) grouped by client or category,
// the matter page, and the event and step summaries shared with the client card. The repo returns rows; these
// functions only order, group and shape them, so they are unit-tested without a database.
import {
  excerpt,
  sortByNameGreekFirst,
  type Chain,
  type EventKind,
  type EventSource,
  type EventSummary,
  type MatterPageResponse,
  type MatterStatus,
  type OffsetUnit,
  type PersonKind,
  type RegisterResponse,
  type Step,
  type StepSummary,
  type DueSource,
  type StepStatus,
} from "@nomodesk/shared";
import { compareNames } from "../people/service.js";

// ---------------------------------------------------------------------------------------------------------------------
// Rows (what the repo returns)
// ---------------------------------------------------------------------------------------------------------------------
export interface EventSummaryRow {
  id: string;
  matterId: string;
  matterCode: string;
  clientId: string;
  occurredOn: string;
  /** `HH:mm` or null. */
  startTime: string | null;
  endTime: string | null;
  minutes: number;
  kind: EventKind;
  note: string | null;
  billable: boolean;
  source: EventSource;
  authorPersonId: string;
  authorName: string;
  authorInitials: string;
  createdAt: Date;
}

export interface StepSummaryRow {
  id: string;
  matterId: string;
  matterCode: string;
  title: string;
  dueOn: string | null;
  isDeadline: boolean;
  anchorLabel: string | null;
  ownerPersonId: string;
  ownerName: string;
  ownerInitials: string;
  /** Position in the chain; null for a standalone step. */
  chainPosition: number | null;
  /** The greater of the chain's step count and its highest position (SPEC §4.11); null for a standalone step. */
  chainLength: number | null;
}

export interface StepRow {
  id: string;
  matterId: string;
  chainId: string | null;
  position: number | null;
  title: string;
  howNote: string | null;
  ownerPersonId: string;
  dueOn: string | null;
  isDeadline: boolean;
  dueSource: DueSource;
  anchorLabel: string | null;
  offsetValue: number | null;
  offsetUnit: OffsetUnit | null;
  status: StepStatus;
  doneAt: Date | null;
  doneBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChainRow {
  id: string;
  matterId: string;
  name: string;
  templateId: string | null;
  version: number;
}

export interface MatterPersonRow {
  id: string;
  fullName: string;
  initials: string;
  kind: PersonKind;
  active: boolean;
  roleTitle: string | null;
}

export interface AnchorDateRow {
  label: string;
  valueOn: string | null;
}

export interface MatterTimeRow {
  billableMinutes: number;
  nonBillableMinutes: number;
  billableAmountCents: number;
  eventCount: number;
}

export interface RegisterMatterRow {
  id: string;
  code: string;
  year: number;
  seq: number;
  title: string;
  clientId: string;
  clientName: string;
  clientShortName: string | null;
  categoryId: string;
  categoryName: string;
  leadPersonId: string;
  openedOn: string;
}

/** Kind and author of the latest entry of a matter (the one that gives the line's "Τελευταίο"). */
export interface RegisterLastEventRow {
  matterId: string;
  occurredOn: string;
  kind: EventKind;
  authorName: string;
  authorInitials: string;
}

/** One matter of a client, for the client card (the matters repo reads it, the clients service shapes it). */
export interface ClientMatterRow {
  id: string;
  code: string;
  year: number;
  seq: number;
  title: string;
  status: MatterStatus;
  categoryId: string;
  categoryName: string;
  leadPersonId: string;
  /** Full name of the lead, also when that person is inactive. */
  leadName: string;
  openedOn: string;
  closedOn: string | null;
}

export interface RegisterClientRow {
  id: string;
  name: string;
  shortName: string | null;
  type: "natural" | "natural_joint" | "legal" | "foreign_legal";
  city: string | null;
  nameSearch: string;
  activeCount: number;
  archivedCount: number;
}

export interface RegisterCategoryRow {
  id: string;
  name: string;
  groupName: string;
  sortOrder: number;
  archived: boolean;
}

// ---------------------------------------------------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------------------------------------------------
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Matter codes in order: by year, then sequence number, then the code text. */
export function compareMatterCodes(a: { year: number; seq: number; code: string }, b: typeof a): number {
  return a.year - b.year || a.seq - b.seq || cmp(a.code, b.code);
}

/** Newest entry first: date, then start time (an entry without time after the timed ones), then creation, then id. */
export function compareEventsNewestFirst(a: EventSummaryRow, b: EventSummaryRow): number {
  if (a.occurredOn !== b.occurredOn) return a.occurredOn > b.occurredOn ? -1 : 1;
  if (a.startTime !== b.startTime) {
    if (a.startTime === null) return 1;
    if (b.startTime === null) return -1;
    return a.startTime > b.startTime ? -1 : 1;
  }
  const created = b.createdAt.getTime() - a.createdAt.getTime();
  return created !== 0 ? created : cmp(b.id, a.id);
}

/** Earliest step first: due date (undated last), then matter code, then id. */
export function compareStepsEarliestFirst(a: StepSummaryRow, b: StepSummaryRow): number {
  if (a.dueOn !== b.dueOn) {
    if (a.dueOn === null) return 1;
    if (b.dueOn === null) return -1;
    return cmp(a.dueOn, b.dueOn);
  }
  return cmp(a.matterCode, b.matterCode) || cmp(a.id, b.id);
}

/**
 * Urgency of a matter against the business date (SPEC §4.11), from the due date of its next step: 0 overdue (due
 * before the business date), 1 due today, 2 quiet (due later, or no dated open step).
 */
export function urgencyRank(nextDueOn: string | null | undefined, businessDate: string): 0 | 1 | 2 {
  if (nextDueOn == null) return 2;
  if (nextDueOn < businessDate) return 0;
  return nextDueOn === businessDate ? 1 : 2;
}

/**
 * Urgent first (SPEC §4.11): by rank, and among two overdue items by due date, oldest first. Answers 0 for two items
 * of the same rank (and, when overdue, the same date): the caller adds its own tie-break.
 */
export function compareUrgency(
  a: { nextDueOn: string | null | undefined },
  b: { nextDueOn: string | null | undefined },
  businessDate: string,
): number {
  const ra = urgencyRank(a.nextDueOn, businessDate);
  const rb = urgencyRank(b.nextDueOn, businessDate);
  if (ra !== rb) return ra - rb;
  return ra === 0 ? cmp(a.nextDueOn as string, b.nextDueOn as string) : 0;
}

/**
 * Clients in name order (Greek before Latin, case and accents ignored, SPEC §4.11), ties by id; a new array. Each
 * name is normalised once (`sortByNameGreekFirst` decorates before sorting).
 */
export function sortClientsByName<T extends { name: string; id: string }>(rows: readonly T[]): T[] {
  return sortByNameGreekFirst(rows);
}

// ---------------------------------------------------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------------------------------------------------
/** An event summary; `noteExcerpt` cuts the note for a card (never mid-character). A missing note is "". */
export function toEventSummary(
  row: EventSummaryRow,
  client: { name: string; shortName: string | null },
  options: { noteExcerpt?: boolean } = {},
): EventSummary {
  const note = row.note ?? "";
  return {
    id: row.id,
    matterId: row.matterId,
    matterCode: row.matterCode,
    clientId: row.clientId,
    clientName: client.name,
    clientShortName: client.shortName,
    occurredOn: row.occurredOn,
    startTime: row.startTime,
    endTime: row.endTime,
    minutes: row.minutes,
    kind: row.kind,
    note: options.noteExcerpt ? excerpt(note) : note,
    billable: row.billable,
    source: row.source,
    authorPersonId: row.authorPersonId,
    authorName: row.authorName,
    authorInitials: row.authorInitials,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toStepSummary(row: StepSummaryRow): StepSummary {
  return {
    id: row.id,
    matterId: row.matterId,
    matterCode: row.matterCode,
    title: row.title,
    dueOn: row.dueOn,
    isDeadline: row.isDeadline,
    anchorLabel: row.anchorLabel,
    ownerPersonId: row.ownerPersonId,
    ownerName: row.ownerName,
    ownerInitials: row.ownerInitials,
    chainPosition: row.chainPosition,
    chainLength: row.chainLength,
  };
}

export function toStep(row: StepRow): Step {
  return {
    id: row.id,
    matterId: row.matterId,
    chainId: row.chainId,
    position: row.position,
    title: row.title,
    howNote: row.howNote,
    ownerPersonId: row.ownerPersonId,
    dueOn: row.dueOn,
    isDeadline: row.isDeadline,
    dueSource: row.dueSource,
    anchorLabel: row.anchorLabel,
    offsetValue: row.offsetValue,
    offsetUnit: row.offsetUnit,
    status: row.status,
    doneAt: row.doneAt ? row.doneAt.toISOString() : null,
    doneBy: row.doneBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Index rows by matter id. */
export function byMatter<T extends { matterId: string }>(rows: readonly T[]): Map<string, T> {
  return new Map(rows.map((row) => [row.matterId, row]));
}

// ---------------------------------------------------------------------------------------------------------------------
// Register (Φάκελοι)
// ---------------------------------------------------------------------------------------------------------------------
export interface RegisterInput {
  groupBy: "client" | "category";
  categoryId: string | null;
  /** The Athens civil date of the business clock, from the route handler (SPEC §2.5). */
  businessDate: string;
  /** Open dated steps of the whole office on active matters, due before and on the business date. */
  dueCounts: { overdue: number; today: number };
  matters: readonly RegisterMatterRow[];
  clients: readonly RegisterClientRow[];
  categories: readonly RegisterCategoryRow[];
  lastEvents: ReadonlyMap<string, RegisterLastEventRow>;
  nextSteps: ReadonlyMap<string, StepSummaryRow>;
}

type RegisterLineOut = RegisterResponse["groups"][number]["matters"][number];

/**
 * The register (SPEC §4.7, §4.11): active matters only, grouped by client or by category; optionally one category
 * (the filter is applied first, then the order). Lines inside a group: overdue first (oldest due date first), then due
 * today, then the rest, ties by matter code. Client groups take the most urgent of their shown lines: overdue groups
 * by their oldest overdue date, then groups due today, then the rest, ties by name (Greek before Latin) and id.
 * Category groups keep the order of the index. The closing line lists every client with no active matter in name
 * order, whatever the filter. The category index, the total and the due counts are always unfiltered.
 */
export function buildRegister(input: RegisterInput): RegisterResponse {
  const { businessDate } = input;
  const activeByCategory = new Map<string, number>();
  for (const m of input.matters) activeByCategory.set(m.categoryId, (activeByCategory.get(m.categoryId) ?? 0) + 1);

  const dueOf = (m: RegisterMatterRow): string | null => input.nextSteps.get(m.id)?.dueOn ?? null;
  const compareLines = (a: RegisterMatterRow, b: RegisterMatterRow): number =>
    compareUrgency({ nextDueOn: dueOf(a) }, { nextDueOn: dueOf(b) }, businessDate) || compareMatterCodes(a, b);
  const shown = input.matters
    .filter((m) => input.categoryId === null || m.categoryId === input.categoryId)
    .sort(compareLines);
  const line = (m: RegisterMatterRow): RegisterLineOut => {
    const next = input.nextSteps.get(m.id);
    const last = input.lastEvents.get(m.id);
    return {
      id: m.id,
      code: m.code,
      title: m.title,
      clientId: m.clientId,
      clientName: m.clientName,
      clientShortName: m.clientShortName,
      categoryId: m.categoryId,
      categoryName: m.categoryName,
      leadPersonId: m.leadPersonId,
      openedOn: m.openedOn,
      lastEventOn: last?.occurredOn ?? null,
      lastEventKind: last?.kind ?? null,
      lastEventAuthorName: last?.authorName ?? null,
      lastEventAuthorInitials: last?.authorInitials ?? null,
      nextStep: next ? toStepSummary(next) : null,
    };
  };

  // Categories in index order: the practice's order, then any archived category that still holds active matters.
  const indexCategories = input.categories.filter((c) => !c.archived || (activeByCategory.get(c.id) ?? 0) > 0);
  const clientsByName = sortClientsByName(input.clients);
  const namePlace = new Map(clientsByName.map((c, i) => [c.id, i]));

  let groups: RegisterResponse["groups"];
  if (input.groupBy === "client") {
    // Lines are already in urgency order, so a group's first line carries its rank and its oldest overdue date.
    groups = clientsByName
      .map((c) => ({ client: c, lines: shown.filter((m) => m.clientId === c.id) }))
      .filter((g) => g.lines.length > 0)
      .sort(
        (a, b) =>
          compareUrgency(
            { nextDueOn: dueOf(a.lines[0] as RegisterMatterRow) },
            { nextDueOn: dueOf(b.lines[0] as RegisterMatterRow) },
            businessDate,
          ) || (namePlace.get(a.client.id) as number) - (namePlace.get(b.client.id) as number),
      )
      .map(({ client: c, lines }) => ({
        id: c.id,
        name: c.name,
        subtitle: c.shortName,
        archivedCount: c.archivedCount,
        matters: lines.map(line),
      }));
  } else {
    groups = indexCategories
      .map((c) => ({
        id: c.id,
        name: c.name,
        subtitle: c.groupName,
        archivedCount: 0,
        matters: shown.filter((m) => m.categoryId === c.id).map(line),
      }))
      .filter((g) => g.matters.length > 0);
  }

  return {
    businessDate,
    dueCounts: { overdue: input.dueCounts.overdue, today: input.dueCounts.today },
    groupBy: input.groupBy,
    categoryId: input.categoryId,
    groups,
    clientsWithoutActiveMatter: clientsByName
      .filter((c) => c.activeCount === 0)
      .map((c) => ({ id: c.id, name: c.name, shortName: c.shortName })),
    categoryIndex: indexCategories.map((c) => ({
      categoryId: c.id,
      name: c.name,
      groupName: c.groupName,
      count: activeByCategory.get(c.id) ?? 0,
    })),
    totalActive: input.matters.length,
  };
}

/** Number of matter lines a register answer carries (for the audit row's count). */
export function registerLineCount(register: RegisterResponse): number {
  return register.groups.reduce((total, g) => total + g.matters.length, 0);
}

// ---------------------------------------------------------------------------------------------------------------------
// Matter page
// ---------------------------------------------------------------------------------------------------------------------
export interface MatterHeaderRow {
  matter: {
    id: string;
    code: string;
    year: number;
    seq: number;
    clientId: string;
    categoryId: string;
    templateId: string | null;
    title: string;
    status: MatterStatus;
    leadPersonId: string;
    counterparty: string | null;
    dropboxRef: string | null;
    rateCents: number | null;
    openedOn: string;
    closedOn: string | null;
    createdAt: Date;
    updatedAt: Date;
  };
  categoryName: string;
  templateName: string | null;
  client: { id: string; name: string; shortName: string | null; dropboxRef: string | null };
}

export interface MatterPageInput {
  header: MatterHeaderRow;
  people: readonly MatterPersonRow[];
  anchorDates: readonly AnchorDateRow[];
  chains: readonly ChainRow[];
  steps: readonly StepRow[];
  time: MatterTimeRow;
}

const byPosition = (a: StepRow, b: StepRow): number =>
  (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER) ||
  a.createdAt.getTime() - b.createdAt.getTime() ||
  cmp(a.id, b.id);

/** Standalone steps: open ones first (earliest due, undated last), then done ones (most recently done first). */
function compareStandalone(a: StepRow, b: StepRow): number {
  if (a.status !== b.status) return a.status === "open" ? -1 : 1;
  if (a.status === "open") {
    if (a.dueOn !== b.dueOn) {
      if (a.dueOn === null) return 1;
      if (b.dueOn === null) return -1;
      return cmp(a.dueOn, b.dueOn);
    }
  } else {
    const done = (b.doneAt?.getTime() ?? 0) - (a.doneAt?.getTime() ?? 0);
    if (done !== 0) return done;
  }
  return a.createdAt.getTime() - b.createdAt.getTime() || cmp(a.id, b.id);
}

/**
 * The matter page: header, client, people (the lead first, then users, then external associates, each by name),
 * named dates, chains with their steps in position order, standalone steps, and the time totals.
 */
export function buildMatterPage(input: MatterPageInput): MatterPageResponse {
  const { matter } = input.header;
  const stepsByChain = new Map<string, StepRow[]>();
  const standalone: StepRow[] = [];
  for (const step of input.steps) {
    if (step.chainId === null) {
      standalone.push(step);
      continue;
    }
    const list = stepsByChain.get(step.chainId) ?? [];
    list.push(step);
    stepsByChain.set(step.chainId, list);
  }
  const chains: Chain[] = input.chains.map((c) => ({
    id: c.id,
    matterId: c.matterId,
    name: c.name,
    templateId: c.templateId,
    version: c.version,
    steps: (stepsByChain.get(c.id) ?? []).sort(byPosition).map(toStep),
  }));

  const kindOrder = (p: MatterPersonRow): number => (p.id === matter.leadPersonId ? 0 : p.kind === "user" ? 1 : 2);
  const people = [...input.people]
    .sort((a, b) => kindOrder(a) - kindOrder(b) || compareNames(a.fullName, b.fullName) || cmp(a.id, b.id))
    .map((p) => ({
      id: p.id,
      fullName: p.fullName,
      initials: p.initials,
      kind: p.kind,
      active: p.active,
      roleTitle: p.roleTitle,
      isLead: p.id === matter.leadPersonId,
    }));

  return {
    matter: {
      id: matter.id,
      code: matter.code,
      year: matter.year,
      seq: matter.seq,
      clientId: matter.clientId,
      categoryId: matter.categoryId,
      templateId: matter.templateId,
      title: matter.title,
      status: matter.status,
      leadPersonId: matter.leadPersonId,
      counterparty: matter.counterparty,
      dropboxRef: matter.dropboxRef,
      rateCents: matter.rateCents,
      openedOn: matter.openedOn,
      closedOn: matter.closedOn,
      createdAt: matter.createdAt.toISOString(),
      updatedAt: matter.updatedAt.toISOString(),
      categoryName: input.header.categoryName,
      templateName: input.header.templateName,
    },
    client: { ...input.header.client },
    people,
    anchorDates: input.anchorDates.map((a) => ({ label: a.label, valueOn: a.valueOn })),
    chains,
    standaloneSteps: standalone.sort(compareStandalone).map(toStep),
    time: { ...input.time },
  };
}
