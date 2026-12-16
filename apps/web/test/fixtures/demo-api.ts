// Mocked API answers built from the demo seed (demo-data.ts). Every answer is parsed with the shared zod schema of its
// route before it is returned, so a contract change in packages/shared breaks the fixture loudly instead of letting a
// screen test pass against a stale shape. `installDemoApi` registers MSW handlers for the routes wave 1 screens read
// and for the three step actions, with state that survives between calls (a quick +15′ is still there on the next read).
import {
  ClientCardResponse,
  MatterPageResponse,
  MeResponse,
  PROBLEM_CONTENT_TYPE,
  PROBLEM_CODES,
  PeopleListResponse,
  PersonSchema,
  PracticeSummaryResponse,
  PublicConfigResponse,
  QuickTimeResponse,
  RegisterResponse,
  StepSchema,
  TimelineResponse,
  TodayActionSchema,
  TodayResponse,
  CategoryListResponse,
  type EventSummary,
  type StepSummary,
} from "@nomodesk/shared";
import { http, HttpResponse } from "msw";
import { onTestFinished } from "vitest";
import { server } from "../setup/server";
import {
  ACTIONS,
  CATEGORIES,
  CLIENTS,
  EVENTS,
  EXTERNALS,
  MATTERS,
  OFFICE_NAME,
  TEMPLATES,
  TODAY,
  USERS,
  type DemoAction,
  type DemoClient,
  type DemoEvent,
  type DemoMatter,
} from "./demo-data";

export const API = "http://api.test";
export { TODAY };

// ---------------------------------------------------------------------------------------------------------------------
// Identifiers: deterministic GUIDs derived from the prototype's short ids ("MT", "c1", "m5", "a16", "e18", "klir").

function guid(kind: number, n: number): string {
  return `${kind.toString(16).padStart(8, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

const num = (key: string): number => Number(key.slice(1));

export const ids = {
  practice: guid(1, 1),
  person: (key: string): string =>
    key.startsWith("x") ? guid(2, 100 + num(key)) : guid(2, USERS.findIndex((u) => u.id === key) + 1),
  client: (key: string): string => guid(3, num(key)),
  matter: (key: string): string => guid(4, num(key)),
  category: (key: string): string => guid(5, CATEGORIES.findIndex((c) => c.id === key) + 1),
  template: (key: string): string => guid(6, num(key)),
  action: (key: string): string => guid(7, num(key)),
  event: (key: string): string => guid(8, num(key)),
  chain: (matterKey: string, name: string): string => {
    const names = [...new Set(ACTIONS.filter((a) => a.m === matterKey && a.chain).map((a) => a.chain))];
    return guid(9, num(matterKey) * 10 + names.indexOf(name) + 1);
  },
};

/** An id no seeded row has (the "unknown uuid" of the not-found rows). */
export const UNKNOWN_ID = guid(15, 0xdead);

// ---------------------------------------------------------------------------------------------------------------------
// Lookups over the demo data.

const matterByKey = (key: string): DemoMatter => {
  const found = MATTERS.find((m) => m.id === key);
  if (!found) throw new Error(`demo matter ${key} does not exist`);
  return found;
};
const clientByKey = (key: string): DemoClient => {
  const found = CLIENTS.find((c) => c.id === key);
  if (!found) throw new Error(`demo client ${key} does not exist`);
  return found;
};
export const matterByCode = (code: string): DemoMatter => {
  const found = MATTERS.find((m) => m.code === code);
  if (!found) throw new Error(`demo matter ${code} does not exist`);
  return found;
};
export const clientByShort = (short: string): DemoClient => {
  const found = CLIENTS.find((c) => c.short === short);
  if (!found) throw new Error(`demo client ${short} does not exist`);
  return found;
};
export const actionByTitle = (title: string): DemoAction => {
  const found = ACTIONS.find((a) => a.t === title);
  if (!found) throw new Error(`demo step "${title}" does not exist`);
  return found;
};
export const personName = (key: string): string =>
  USERS.find((u) => u.id === key)?.name ?? EXTERNALS.find((x) => x.id === key)?.name ?? key;
export const personInitials = (key: string): string => {
  const user = USERS.find((u) => u.id === key);
  if (user) return user.ini;
  return personName(key)
    .split(" ")
    .map((word) => word.charAt(0))
    .join("")
    .slice(0, 2);
};
const isExternal = (key: string): boolean => key.startsWith("x");
const rateCents = (key: string): number => (isExternal(key) ? 0 : (USERS.find((u) => u.id === key)?.rate ?? 0) * 100);
const categoryName = (key: string): string => CATEGORIES.find((c) => c.id === key)?.name ?? key;
const activeMatters = (): DemoMatter[] => MATTERS.filter((m) => m.status === "active");
const matterEvents = (matterKey: string): DemoEvent[] => EVENTS.filter((e) => e.m === matterKey);

const KIND_BY_LABEL: Record<string, EventSummary["kind"]> = {
  "Σημείωση": "note",
  "Τηλεφωνική επικοινωνία": "call",
  "Συνάντηση": "meeting",
  "Επίσκεψη σε υπηρεσία": "office_visit",
  "Σύνταξη εγγράφου": "drafting",
  "Γνωμοδότηση": "opinion",
  "Επίδοση": "service",
  "Παραλαβή εγγράφου": "document_received",
  "Κατάθεση": "filing",
};

function minutesOf(e: DemoEvent): number {
  if (!e.from || !e.to) return 0;
  const [fh, fm] = e.from.split(":").map(Number) as [number, number];
  const [th, tm] = e.to.split(":").map(Number) as [number, number];
  return th * 60 + tm - (fh * 60 + fm);
}

/** Creation instant of a seeded event follows its date and start time (SPEC reviewFocus of the seed card). */
function createdAt(e: DemoEvent): string {
  return new Date(`${e.d}T${e.from ?? "12:00"}:00+02:00`).toISOString();
}

// ---------------------------------------------------------------------------------------------------------------------
// Builders. Each one parses its result with the shared schema.

export function person(key: string) {
  const user = USERS.find((u) => u.id === key);
  if (user) {
    return PersonSchema.parse({
      id: ids.person(key),
      kind: "user",
      fullName: user.name,
      initials: user.ini,
      roleTitle: user.role,
      office: user.office,
      email: user.email,
      defaultRateCents: user.rate * 100,
      isAdmin: user.admin === true,
      active: true,
    });
  }
  const external = EXTERNALS.find((x) => x.id === key);
  if (!external) throw new Error(`demo person ${key} does not exist`);
  return PersonSchema.parse({
    id: ids.person(key),
    kind: "external",
    fullName: external.name,
    initials: personInitials(key),
    roleTitle: external.role,
    office: null,
    email: null,
    defaultRateCents: 0,
    isAdmin: false,
    active: true,
  });
}

const practice = { id: ids.practice, name: OFFICE_NAME, timezone: "Europe/Athens" };

export function meResponse(userKey: string, firstLogin = false) {
  return MeResponse.parse({ person: person(userKey), practice, firstLogin });
}

export function configResponse(flags: { demoMode: boolean; mailEnabled: boolean }) {
  return PublicConfigResponse.parse({ ...flags, version: "test" });
}

export function practiceSummary() {
  return PracticeSummaryResponse.parse({
    practice,
    categoryNames: CATEGORIES.map((c) => c.name),
    templateNames: TEMPLATES.map((t) => t.name),
    counts: {
      categories: CATEGORIES.length,
      templates: TEMPLATES.length,
      matters: MATTERS.length,
      clients: CLIENTS.length,
      activeMatters: activeMatters().length,
      archivedMatters: MATTERS.length - activeMatters().length,
    },
  });
}

function stepFields(a: DemoAction, done = a.done === true) {
  return {
    id: ids.action(a.id),
    matterId: ids.matter(a.m),
    chainId: a.chain ? ids.chain(a.m, a.chain) : null,
    position: a.chain ? (a.step ?? null) : null,
    title: a.t,
    howNote: a.how ?? null,
    ownerPersonId: ids.person(a.who),
    dueOn: a.due,
    isDeadline: a.deadline === true,
    dueSource: a.chain ? "template" : "manual",
    anchorLabel: null,
    offsetValue: null,
    offsetUnit: null,
    status: done ? "done" : "open",
    doneAt: done ? new Date(`${a.due}T10:00:00Z`).toISOString() : null,
    doneBy: done ? ids.person(a.who) : null,
    createdAt: "2026-09-22T07:00:00.000Z",
    updatedAt: "2026-09-22T07:00:00.000Z",
  };
}

export function step(a: DemoAction, done?: boolean) {
  return StepSchema.parse(stepFields(a, done));
}

/** Chain length of SPEC section 4.11: the greater of the steps in the chain (done and open) and the highest position. */
function chainLengthOf(a: DemoAction): number | null {
  if (!a.chain) return null;
  const chain = ACTIONS.filter((x) => x.m === a.m && x.chain === a.chain);
  return Math.max(chain.length, ...chain.map((x) => x.step ?? 0));
}

function stepSummary(a: DemoAction): StepSummary {
  const matter = matterByKey(a.m);
  // Built apart so the wave 2 fields (not in the shared type until the contract card lands) are not an excess property.
  const summary = {
    id: ids.action(a.id),
    matterId: ids.matter(a.m),
    matterCode: matter.code,
    title: a.t,
    dueOn: a.due,
    isDeadline: a.deadline === true,
    anchorLabel: null,
    ownerPersonId: ids.person(a.who),
    ownerName: personName(a.who),
    ownerInitials: personInitials(a.who),
    chainPosition: a.chain ? (a.step ?? null) : null,
    chainLength: chainLengthOf(a),
  };
  return summary;
}

const openSteps = (matterKey: string): DemoAction[] =>
  ACTIONS.filter((a) => a.m === matterKey && !a.done).sort((x, y) => x.due.localeCompare(y.due));

function nextStepOf(matterKey: string): StepSummary | null {
  const first = openSteps(matterKey)[0];
  return first ? stepSummary(first) : null;
}

function eventSummaryOf(e: DemoEvent): EventSummary {
  const matter = matterByKey(e.m);
  const client = clientByKey(matter.client);
  return {
    id: ids.event(e.id),
    matterId: ids.matter(e.m),
    matterCode: matter.code,
    clientId: ids.client(matter.client),
    clientName: client.name,
    clientShortName: client.short,
    occurredOn: e.d,
    startTime: e.from ?? null,
    endTime: e.to ?? null,
    minutes: minutesOf(e),
    kind: KIND_BY_LABEL[e.kind] ?? "note",
    note: e.note,
    billable: e.bill,
    source: "composer",
    authorPersonId: ids.person(e.by),
    authorName: personName(e.by),
    authorInitials: personInitials(e.by),
    createdAt: createdAt(e),
  };
}

const latestFirst = (a: DemoEvent, b: DemoEvent): number =>
  b.d.localeCompare(a.d) || (b.from ?? "").localeCompare(a.from ?? "");

// ---------------------------------------------------------------------------------------------------------------------
// Σήμερα, with the state of the session (what was completed, what was logged with +15′/+30′).

export interface TodayState {
  completed: Set<string>;
  /** Minutes logged today with one-click time, by step key ("a16"). */
  quick: Map<string, number>;
}

export function newTodayState(): TodayState {
  return { completed: new Set(), quick: new Map() };
}

/** The quick event is created "now": after every seeded entry of the day. */
const QUICK_CREATED_AT = "2026-12-14T08:00:00.000Z";

function quickEvents(state: TodayState, meKey: string): EventSummary[] {
  return [...state.quick.entries()].map(([actionKey, minutes]) => {
    const action = ACTIONS.find((a) => a.id === actionKey) as DemoAction;
    const matter = matterByKey(action.m);
    const client = clientByKey(matter.client);
    return {
      id: guid(8, 900 + num(actionKey)),
      matterId: ids.matter(matter.id),
      matterCode: matter.code,
      clientId: ids.client(client.id),
      clientName: client.name,
      clientShortName: client.short,
      occurredOn: TODAY,
      startTime: null,
      endTime: null,
      minutes,
      kind: "note" as const,
      note: action.t,
      billable: true,
      source: "quick" as const,
      authorPersonId: ids.person(meKey),
      authorName: personName(meKey),
      authorInitials: personInitials(meKey),
      createdAt: QUICK_CREATED_AT,
    };
  });
}

export function todayResponse(state: TodayState, scope: "office" | "me", meKey = "MT") {
  const mine = (a: DemoAction): boolean => scope === "office" || a.who === meKey;
  const open = ACTIONS.filter(
    (a) => !a.done && !state.completed.has(a.id) && matterByKey(a.m).status === "active" && mine(a),
  );
  const toAction = (a: DemoAction) => {
    const matter = matterByKey(a.m);
    const client = clientByKey(matter.client);
    return TodayActionSchema.parse({
      ...stepFields(a),
      matterCode: matter.code,
      matterTitle: matter.title,
      clientId: ids.client(client.id),
      clientName: client.name,
      clientShortName: client.short,
      ownerName: personName(a.who),
      ownerInitials: personInitials(a.who),
      loggedTodayMinutes: state.quick.get(a.id) ?? 0,
      chainLength: chainLengthOf(a),
    });
  };
  const end = new Date(`${TODAY}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 4);
  const last = end.toISOString().slice(0, 10);
  const byDue = (a: DemoAction, b: DemoAction) => a.due.localeCompare(b.due);

  const seededToday = EVENTS.filter((e) => e.d === TODAY);
  const everyToday: EventSummary[] = [...seededToday.map(eventSummaryOf), ...quickEvents(state, meKey)];
  const shown = everyToday.filter((e) => scope === "office" || e.authorPersonId === ids.person(meKey));
  const sum = (events: EventSummary[]) => events.reduce((total, e) => total + e.minutes, 0);

  return TodayResponse.parse({
    date: TODAY,
    scope,
    overdue: open.filter((a) => a.due < TODAY).sort(byDue).map(toAction),
    today: open.filter((a) => a.due === TODAY).map(toAction),
    upcoming: open.filter((a) => a.due > TODAY && a.due <= last).sort(byDue).map(toAction),
    logged: {
      events: shown.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      myMinutes: sum(everyToday.filter((e) => e.authorPersonId === ids.person(meKey))),
      officeMinutes: sum(everyToday),
    },
  });
}

export function quickTimeResponse(state: TodayState, actionKey: string, meKey = "MT") {
  const action = ACTIONS.find((a) => a.id === actionKey) as DemoAction;
  const matter = matterByKey(action.m);
  const everyToday = [...EVENTS.filter((e) => e.d === TODAY).map(eventSummaryOf), ...quickEvents(state, meKey)];
  const sum = (events: EventSummary[]) => events.reduce((total, e) => total + e.minutes, 0);
  return QuickTimeResponse.parse({
    eventId: guid(8, 900 + num(actionKey)),
    actionId: ids.action(actionKey),
    matterId: ids.matter(matter.id),
    matterCode: matter.code,
    occurredOn: TODAY,
    minutes: state.quick.get(actionKey) ?? 0,
    myMinutesToday: sum(everyToday.filter((e) => e.authorPersonId === ids.person(meKey))),
    officeMinutesToday: sum(everyToday),
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Φάκελοι register.

export function registerResponse(query: { groupBy?: "client" | "category"; categoryId?: string } = {}) {
  const groupBy = query.groupBy ?? "client";
  const filter = query.categoryId ? CATEGORIES.find((c) => ids.category(c.id) === query.categoryId) : undefined;
  const matters = activeMatters().filter((m) => !filter || m.cat === filter.id);
  const line = (m: DemoMatter) => {
    const client = clientByKey(m.client);
    const last = [...matterEvents(m.id)].sort(latestFirst)[0];
    return {
      id: ids.matter(m.id),
      code: m.code,
      title: m.title,
      clientId: ids.client(client.id),
      clientName: client.name,
      clientShortName: client.short,
      categoryId: ids.category(m.cat),
      categoryName: categoryName(m.cat),
      leadPersonId: ids.person(m.lead),
      openedOn: m.opened,
      lastEventOn: last ? last.d : null,
      lastEventKind: last ? (KIND_BY_LABEL[last.kind] ?? "note") : null,
      lastEventAuthorName: last ? personName(last.by) : null,
      lastEventAuthorInitials: last ? personInitials(last.by) : null,
      nextStep: nextStepOf(m.id),
    };
  };
  const order = (pick: (m: DemoMatter) => string): string[] => [...new Set(matters.map(pick))];
  const groups =
    groupBy === "client"
      ? order((m) => m.client).map((clientKey) => {
          const client = clientByKey(clientKey);
          return {
            id: ids.client(clientKey),
            name: client.name,
            subtitle: client.short,
            archivedCount: MATTERS.filter((m) => m.client === clientKey && m.status === "archived").length,
            matters: matters.filter((m) => m.client === clientKey).map(line),
          };
        })
      : order((m) => m.cat).map((catKey) => ({
          id: ids.category(catKey),
          name: categoryName(catKey),
          subtitle: CATEGORIES.find((c) => c.id === catKey)?.group ?? null,
          archivedCount: 0,
          matters: matters.filter((m) => m.cat === catKey).map(line),
        }));
  const withActive = new Set(activeMatters().map((m) => m.client));
  const openDated = ACTIONS.filter((a) => !a.done && matterByKey(a.m).status === "active");
  return RegisterResponse.parse({
    businessDate: TODAY,
    dueCounts: {
      overdue: openDated.filter((a) => a.due < TODAY).length,
      today: openDated.filter((a) => a.due === TODAY).length,
    },
    groupBy,
    categoryId: filter ? ids.category(filter.id) : null,
    groups,
    clientsWithoutActiveMatter: CLIENTS.filter((c) => !withActive.has(c.id)).map((c) => ({
      id: ids.client(c.id),
      name: c.name,
      shortName: c.short,
    })),
    categoryIndex: CATEGORIES.map((c) => ({
      categoryId: ids.category(c.id),
      name: c.name,
      groupName: c.group,
      count: activeMatters().filter((m) => m.cat === c.id).length,
    })),
    totalActive: activeMatters().length,
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Client card.

const CLIENT_TYPE: Record<string, "natural" | "natural_joint" | "legal" | "foreign_legal"> = {
  "Φυσικό πρόσωπο": "natural",
  "Φυσικά πρόσωπα": "natural_joint",
  "Νομικό πρόσωπο": "legal",
  "Αλλοδαπό νομικό πρόσωπο": "foreign_legal",
};

export function clientCardResponse(clientKey: string) {
  const client = clientByKey(clientKey);
  const matters = MATTERS.filter((m) => m.client === clientKey);
  const summary = (m: DemoMatter) => {
    const last = [...matterEvents(m.id)].sort(latestFirst)[0];
    return {
      id: ids.matter(m.id),
      code: m.code,
      title: m.title,
      status: m.status,
      categoryId: ids.category(m.cat),
      categoryName: categoryName(m.cat),
      leadPersonId: ids.person(m.lead),
      openedOn: m.opened,
      closedOn: m.closed ?? null,
      leadName: personName(m.lead),
      lastEvent: last ? eventSummaryOf(last) : null,
      nextStep: m.status === "active" ? nextStepOf(m.id) : null,
    };
  };
  const active = matters.filter((m) => m.status === "active").sort((a, b) => b.opened.localeCompare(a.opened));
  const archived = matters
    .filter((m) => m.status === "archived")
    .sort((a, b) => (b.closed ?? "").localeCompare(a.closed ?? ""));
  const everyEvent = matters.flatMap((m) => matterEvents(m.id)).sort(latestFirst);
  const nextSteps = active.flatMap((m) => openSteps(m.id)).sort((a, b) => a.due.localeCompare(b.due));
  return ClientCardResponse.parse({
    businessDate: TODAY,
    client: {
      id: ids.client(clientKey),
      name: client.name,
      shortName: client.short,
      type: CLIENT_TYPE[client.type] ?? "natural",
      taxId: /^\d{9}$/.test(client.afm) ? client.afm : null,
      city: client.city,
      contactName: client.contact,
      phone: client.phone,
      email: client.email,
      dropboxRef: client.dropbox,
      clientSince: Number(client.since),
      createdAt: "2026-01-05T08:00:00.000Z",
      updatedAt: "2026-01-05T08:00:00.000Z",
    },
    activeMatters: active.map(summary),
    archivedMatters: archived.map(summary),
    lastEvent: everyEvent[0] ? eventSummaryOf(everyEvent[0]) : null,
    nextStep: nextSteps[0] ? stepSummary(nextSteps[0]) : null,
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Matter page and timeline.

export function matterPageResponse(matterKey: string) {
  const m = matterByKey(matterKey);
  const client = clientByKey(m.client);
  const [, year, seq] = /Φ-(\d{4})\/(\d{3})/.exec(m.code) as RegExpExecArray;
  const events = matterEvents(m.id);
  const billable = events.filter((e) => e.bill);
  const chainNames = [...new Set(ACTIONS.filter((a) => a.m === m.id && a.chain).map((a) => a.chain as string))];
  const amount = (e: DemoEvent) => Math.floor((minutesOf(e) * rateCents(e.by) + 30) / 60);
  return MatterPageResponse.parse({
    matter: {
      id: ids.matter(m.id),
      code: m.code,
      year: Number(year),
      seq: Number(seq),
      clientId: ids.client(client.id),
      categoryId: ids.category(m.cat),
      templateId: m.tpl ? ids.template(m.tpl) : null,
      title: m.title,
      status: m.status,
      leadPersonId: ids.person(m.lead),
      counterparty: m.counter ?? null,
      dropboxRef: m.dropbox,
      rateCents: null,
      openedOn: m.opened,
      closedOn: m.closed ?? null,
      createdAt: `${m.opened}T07:00:00.000Z`,
      updatedAt: `${m.opened}T07:00:00.000Z`,
      categoryName: categoryName(m.cat),
      templateName: m.tpl ? (TEMPLATES.find((t) => t.id === m.tpl)?.name ?? null) : null,
    },
    client: { id: ids.client(client.id), name: client.name, shortName: client.short, dropboxRef: client.dropbox },
    people: m.people.map((key) => ({
      id: ids.person(key),
      fullName: personName(key),
      initials: personInitials(key),
      kind: isExternal(key) ? "external" : "user",
      active: true,
      roleTitle: isExternal(key)
        ? (EXTERNALS.find((x) => x.id === key)?.role ?? null)
        : (USERS.find((u) => u.id === key)?.role ?? null),
      isLead: key === m.lead,
    })),
    anchorDates: [],
    chains: chainNames.map((name) => ({
      id: ids.chain(m.id, name),
      matterId: ids.matter(m.id),
      name,
      templateId: m.tpl ? ids.template(m.tpl) : null,
      version: 1,
      steps: ACTIONS.filter((a) => a.m === m.id && a.chain === name)
        .sort((a, b) => (a.step ?? 0) - (b.step ?? 0))
        .map((a) => stepFields(a)),
    })),
    standaloneSteps: ACTIONS.filter((a) => a.m === m.id && !a.chain)
      .sort((a, b) => Number(a.done === true) - Number(b.done === true) || a.due.localeCompare(b.due))
      .map((a) => stepFields(a)),
    time: {
      billableMinutes: billable.reduce((total, e) => total + minutesOf(e), 0),
      nonBillableMinutes: events.filter((e) => !e.bill).reduce((total, e) => total + minutesOf(e), 0),
      billableAmountCents: billable.reduce((total, e) => total + amount(e), 0),
      eventCount: events.length,
    },
  });
}

export function timelineResponse(matterKey: string) {
  const events = [...matterEvents(matterKey)].sort(latestFirst);
  return TimelineResponse.parse({
    events: events.map((e) => ({
      id: ids.event(e.id),
      matterId: ids.matter(e.m),
      occurredOn: e.d,
      startTime: e.from ?? null,
      endTime: e.to ?? null,
      minutes: minutesOf(e),
      kind: KIND_BY_LABEL[e.kind] ?? "note",
      note: e.note,
      authorPersonId: ids.person(e.by),
      authorName: personName(e.by),
      authorInitials: personInitials(e.by),
      authorKind: isExternal(e.by) ? "external" : "user",
      billable: e.bill,
      rateCents: e.bill ? rateCents(e.by) : 0,
      amountCents: e.bill ? Math.floor((minutesOf(e) * rateCents(e.by) + 30) / 60) : 0,
      source: "composer",
      sourceActionId: null,
      createdBy: ids.person(e.by),
      createdAt: createdAt(e),
      updatedAt: createdAt(e),
      links: [],
      attachments: [],
    })),
    nextCursor: null,
  });
}

export function categoriesResponse() {
  return CategoryListResponse.parse({
    categories: CATEGORIES.map((c, index) => ({
      id: ids.category(c.id),
      name: c.name,
      groupName: c.group,
      sortOrder: index + 1,
      archived: false,
      matterCount: MATTERS.filter((m) => m.cat === c.id).length,
    })),
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// MSW handlers.

export function problem(status: number, code: string, requestId = "req-test-0001") {
  return HttpResponse.json(
    { type: "about:blank", title: `HTTP ${status}`, status, code, requestId },
    { status, headers: { "content-type": PROBLEM_CONTENT_TYPE } },
  );
}

export interface DemoApiOptions {
  /** Person key ("MT", "NP", …) whose session answers GET /me; null answers 401. Default MT. */
  user?: string | null;
  firstLogin?: boolean;
  demoMode?: boolean;
  mailEnabled?: boolean;
}

export interface Call {
  method: string;
  path: string;
  search: string;
  status: number;
}

export interface DemoApi {
  state: TodayState;
  /** Every answered request, in order. */
  calls: Call[];
  /** Every request the page started towards the API origin, answered or not, as "METHOD /path". */
  requests: string[];
  /** True once the API has answered a request such as "GET /config". */
  answered(key: string): boolean;
  /** Requests started towards the API that change something (anything but GET and HEAD). */
  writes(): string[];
}

/** Registers the handlers for the wave 1 screens and records every answered request. */
export function installDemoApi(options: DemoApiOptions = {}): DemoApi {
  const user = options.user === undefined ? "MT" : options.user;
  const state = newTodayState();
  const calls: Call[] = [];
  const requests: string[] = [];
  const config = { demoMode: options.demoMode ?? false, mailEnabled: options.mailEnabled ?? true };

  const listener = ({ request, response }: { request: Request; response: Response }) => {
    const url = new URL(request.url);
    if (url.origin !== API) return;
    calls.push({ method: request.method, path: url.pathname, search: url.search, status: response.status });
  };
  const started = ({ request }: { request: Request }) => {
    const url = new URL(request.url);
    if (url.origin === API) requests.push(`${request.method} ${url.pathname}`);
  };
  server.events.on("response:mocked", listener);
  server.events.on("request:start", started);
  onTestFinished(() => {
    server.events.removeListener("response:mocked", listener);
    server.events.removeListener("request:start", started);
  });

  const guard = <T>(answer: () => T) => (user === null ? problem(401, PROBLEM_CODES.unauthenticated) : answer());
  const keyOf = (table: "client" | "matter", id: string): string | undefined =>
    (table === "client" ? CLIENTS : MATTERS).find((row) => ids[table](row.id) === id)?.id;

  server.use(
    http.get(`${API}/me`, () =>
      guard(() => HttpResponse.json(meResponse(user as string, options.firstLogin ?? false))),
    ),
    http.get(`${API}/config`, () => HttpResponse.json(configResponse(config))),
    http.get(`${API}/practice/summary`, () => guard(() => HttpResponse.json(practiceSummary()))),
    http.get(`${API}/people`, () =>
      guard(() =>
        HttpResponse.json(
          PeopleListResponse.parse({ people: [...USERS.map((u) => person(u.id)), ...EXTERNALS.map((x) => person(x.id))] }),
        ),
      ),
    ),
    http.get(`${API}/categories`, () => guard(() => HttpResponse.json(categoriesResponse()))),
    http.get(`${API}/today`, ({ request }) =>
      guard(() => {
        const scope = new URL(request.url).searchParams.get("scope") === "me" ? "me" : "office";
        return HttpResponse.json(todayResponse(state, scope, user as string));
      }),
    ),
    http.get(`${API}/business-date`, () => guard(() => HttpResponse.json({ businessDate: TODAY }))),
    http.post(`${API}/actions/:actionId/quick-time`, async ({ params, request }) =>
      guard(async () => {
        const action = ACTIONS.find((a) => ids.action(a.id) === params.actionId);
        const body = (await request.json()) as { minutes?: number };
        if (!action || (body.minutes !== 15 && body.minutes !== 30)) return problem(400, PROBLEM_CODES.validation);
        state.quick.set(action.id, (state.quick.get(action.id) ?? 0) + body.minutes);
        return HttpResponse.json(quickTimeResponse(state, action.id, user as string));
      }),
    ),
    http.post(`${API}/actions/:actionId/complete`, ({ params }) =>
      guard(() => {
        const action = ACTIONS.find((a) => ids.action(a.id) === params.actionId);
        if (!action) return problem(404, PROBLEM_CODES.notFound);
        state.completed.add(action.id);
        return HttpResponse.json(step(action, true));
      }),
    ),
    http.post(`${API}/actions/:actionId/reopen`, ({ params }) =>
      guard(() => {
        const action = ACTIONS.find((a) => ids.action(a.id) === params.actionId);
        if (!action) return problem(404, PROBLEM_CODES.notFound);
        state.completed.delete(action.id);
        return HttpResponse.json(step(action, false));
      }),
    ),
    http.get(`${API}/register`, ({ request }) =>
      guard(() => {
        const query = new URL(request.url).searchParams;
        return HttpResponse.json(
          registerResponse({
            groupBy: query.get("groupBy") === "category" ? "category" : "client",
            ...(query.get("categoryId") ? { categoryId: query.get("categoryId") as string } : {}),
          }),
        );
      }),
    ),
    http.get(`${API}/clients/:clientId`, ({ params }) =>
      guard(() => {
        const key = keyOf("client", String(params.clientId));
        return key ? HttpResponse.json(clientCardResponse(key)) : problem(404, PROBLEM_CODES.notFound);
      }),
    ),
    http.get(`${API}/matters/:matterId/events`, ({ params }) =>
      guard(() => {
        const key = keyOf("matter", String(params.matterId));
        return key ? HttpResponse.json(timelineResponse(key)) : problem(404, PROBLEM_CODES.notFound);
      }),
    ),
    http.get(`${API}/matters/:matterId`, ({ params }) =>
      guard(() => {
        const key = keyOf("matter", String(params.matterId));
        return key ? HttpResponse.json(matterPageResponse(key)) : problem(404, PROBLEM_CODES.notFound);
      }),
    ),
  );

  return {
    state,
    calls,
    requests,
    answered: (key) => calls.some((call) => `${call.method} ${call.path}` === key),
    writes: () => requests.filter((request) => !/^(GET|HEAD) /.test(request)),
  };
}
