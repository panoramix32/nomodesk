// Wave 2 mocked API: everything of wave 1 (installDemoApi) plus the writes and reads of wave 2 (composer, lookup, new
// client, new matter, step editing, named dates, matter edit). It works on the same demo seed (demo-data.ts): a write
// changes the seed arrays in place, so every wave 1 builder in demo-api.ts answers from the changed data, and the arrays
// are put back when the test ends. Answers that wave 2 changes (order of Φάκελοι and of the client card) are the wave 1
// answers put in the order of SPEC section 4.11, the way the API of T-31 sends them. Every answer is parsed with the
// shared schema of its route.
import {
  AttachmentSchema,
  ChainSchema,
  ClientDuplicatesResponse,
  ClientListResponse,
  ClientSchema,
  CreateActionRequest,
  CreateClientRequest,
  CreateEventRequest,
  EventCreatedResponse,
  LookupResponse,
  MatterOpenedResponse,
  MatterPageResponse,
  NextCodeResponse,
  OpenMatterRequest,
  PROBLEM_CODES,
  ReplaceChainStepsRequest,
  SetAnchorDatesRequest,
  StepSchema,
  TemplateListResponse,
  TimelineEventSchema,
  UpdateClientRequest,
  UpdateEventRequest,
  UpdateMatterRequest,
  formatMatterCode,
  inferLinkKind,
  instantiateTemplate,
  isPossibleDuplicate,
  normalizeGreek,
  type EventLink,
  type StepSummary,
} from "@nomodesk/shared";
import { http, HttpResponse } from "msw";
import { onTestFinished } from "vitest";
import { server } from "../setup/server";
import { ACTIONS, CATEGORIES, CLIENTS, EVENTS, EXTERNALS, MATTERS, TEMPLATES, TODAY, USERS } from "./demo-data";
import type { DemoAction, DemoClient, DemoEvent, DemoMatter } from "./demo-data";
import {
  API,
  clientCardResponse,
  ids,
  installDemoApi,
  matterByCode,
  matterPageResponse,
  meResponse,
  person,
  problem,
  registerResponse,
  step,
  timelineResponse,
  todayResponse,
  type DemoApi,
  type DemoApiOptions,
} from "./demo-api";

// ---------------------------------------------------------------------------------------------------------------------
// Identifiers and small helpers.

function guid(kind: number, n: number): string {
  return `${kind.toString(16).padStart(8, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}
const num = (key: string): number => Number(key.slice(1));

const KIND_LABEL_BY_KEY: Record<string, string> = {
  note: "Σημείωση",
  call: "Τηλεφωνική επικοινωνία",
  meeting: "Συνάντηση",
  office_visit: "Επίσκεψη σε υπηρεσία",
  drafting: "Σύνταξη εγγράφου",
  opinion: "Γνωμοδότηση",
  service: "Επίδοση",
  document_received: "Παραλαβή εγγράφου",
  filing: "Κατάθεση",
};
const CLIENT_TYPE_LABEL: Record<string, string> = {
  natural: "Φυσικό πρόσωπο",
  natural_joint: "Φυσικά πρόσωπα",
  legal: "Νομικό πρόσωπο",
  foreign_legal: "Αλλοδαπό νομικό πρόσωπο",
};
const CLIENT_TYPE_KEY: Record<string, "natural" | "natural_joint" | "legal" | "foreign_legal"> = {
  "Φυσικό πρόσωπο": "natural",
  "Φυσικά πρόσωπα": "natural_joint",
  "Νομικό πρόσωπο": "legal",
  "Αλλοδαπό νομικό πρόσωπο": "foreign_legal",
};

const personKeys = (): string[] => [...USERS.map((u) => u.id), ...EXTERNALS.map((x) => x.id)];
const personKeyOf = (id: string): string | undefined => personKeys().find((key) => ids.person(key) === id);
const isExternalKey = (key: string): boolean => key.startsWith("x");
const matterKeyOf = (id: string): string | undefined => MATTERS.find((m) => ids.matter(m.id) === id)?.id;
const clientKeyOf = (id: string): string | undefined => CLIENTS.find((c) => ids.client(c.id) === id)?.id;
const eventKeyOf = (id: string): string | undefined => EVENTS.find((e) => ids.event(e.id) === id)?.id;
const actionKeyOf = (id: string): string | undefined => ACTIONS.find((a) => ids.action(a.id) === id)?.id;

/** The name order of SPEC section 4.11: Greek before Latin before anything else, then normalised text, then as written. */
export function compareNamesGreekFirst(a: string, b: string): number {
  const script = (text: string): number => {
    const first = normalizeGreek(text).charAt(0);
    if (/[α-ω]/.test(first)) return 0;
    if (/[a-z]/.test(first)) return 1;
    return 2;
  };
  const na = normalizeGreek(a);
  const nb = normalizeGreek(b);
  return script(a) - script(b) || (na < nb ? -1 : na > nb ? 1 : 0) || (a < b ? -1 : a > b ? 1 : 0);
}

const matterSeq = (code: string): number => Number(code.slice(-3)) + Number(code.slice(2, 6)) * 1000;

// ---------------------------------------------------------------------------------------------------------------------
// Templates (GET /templates): the first one is the "Αποδοχή κληρονομιάς" template with a named date.

const DEATH_DATE = "Ημερομηνία θανάτου";
const REVIEWED_AT = "2026-12-01T10:00:00.000Z";

interface TemplateStepDef {
  title: string;
  how: string;
  offset: number;
  unit: "days" | "months";
  owner: string | "lead";
  deadline?: boolean;
  anchor?: boolean;
}

const TEMPLATE_STEPS: Record<string, TemplateStepDef[]> = {
  t1: [
    { title: "Πιστοποιητικά θανάτου και πλησιεστέρων συγγενών", how: "Ληξιαρχείο και Δήμος: πιστοποιητικό θανάτου, πιστοποιητικό οικογενειακής κατάστασης.", offset: 7, unit: "days", owner: "TL" },
    { title: "Πιστοποιητικό μη δημοσίευσης διαθήκης", how: "Ειρηνοδικείο και Πρωτοδικείο: αίτηση για πιστοποιητικό.", offset: 14, unit: "days", owner: "TL" },
    { title: "Δήλωση φόρου κληρονομιάς (myPROPERTY)", how: "Υποβολή μέσω myPROPERTY εντός έξι μηνών από τον θάνατο.", offset: 6, unit: "months", owner: "NP", deadline: true, anchor: true },
    { title: "Ενημέρωση πελάτη για την υπογραφή της πράξης αποδοχής", how: "Συνεννόηση με τον συμβολαιογράφο για ημέρα και ώρα.", offset: 21, unit: "days", owner: "lead" },
    { title: "Υπογραφή πράξης αποδοχής στον συμβολαιογράφο", how: "Παρουσία του πελάτη με ταυτότητα και ΑΦΜ.", offset: 28, unit: "days", owner: "lead" },
    { title: "Καταχώριση της πράξης αποδοχής στο Κτηματολόγιο", how: "Ηλεκτρονική υποβολή του συμβολαίου και των πιστοποιητικών.", offset: 45, unit: "days", owner: "TL" },
  ],
  t2: [
    { title: "Λήψη πιστοποιητικού μη δημοσίευσης", how: "Αίτηση στο Πρωτοδικείο.", offset: 5, unit: "days", owner: "TL" },
    { title: "Σύνταξη αίτησης δημοσίευσης διαθήκης", how: "Σύμφωνα με το υπόδειγμα του γραφείου.", offset: 10, unit: "days", owner: "lead" },
    { title: "Κατάθεση της αίτησης στο Πρωτοδικείο", how: "Με το ειδικό τέλος κατάθεσης.", offset: 15, unit: "days", owner: "lead" },
  ],
};
const GENERIC_STEPS: TemplateStepDef[] = [
  { title: "Πρώτη συνάντηση με τον πελάτη", how: "Καταγραφή του αιτήματος και των εγγράφων.", offset: 3, unit: "days", owner: "lead" },
  { title: "Συγκέντρωση εγγράφων", how: "Κατάλογος εγγράφων προς τον πελάτη.", offset: 10, unit: "days", owner: "TL" },
  { title: "Πρώτο σχέδιο", how: "Για έλεγχο από τον υπεύθυνο.", offset: 20, unit: "days", owner: "lead" },
];

export function templatesResponse(categoryId?: string) {
  const anchorId = guid(11, 1);
  return TemplateListResponse.parse({
    templates: TEMPLATES.filter((t) => !categoryId || ids.category(t.cat) === categoryId).map((t, index) => ({
      id: ids.template(t.id),
      categoryId: ids.category(t.cat),
      name: t.name,
      sortOrder: index + 1,
      reviewedAt: t.id === "t2" ? REVIEWED_AT : null,
      reviewedBy: t.id === "t2" ? ids.person("MT") : null,
      archived: false,
      anchors: t.id === "t1" ? [{ id: anchorId, label: DEATH_DATE, sortOrder: 1 }] : [],
      steps: (TEMPLATE_STEPS[t.id] ?? GENERIC_STEPS).map((s, i) => ({
        id: guid(12, num(t.id) * 100 + i + 1),
        position: i + 1,
        title: s.title,
        howNote: s.how,
        anchorId: s.anchor ? anchorId : null,
        anchorLabel: s.anchor ? DEATH_DATE : null,
        offsetValue: s.offset,
        offsetUnit: s.unit,
        ownerMode: s.owner === "lead" ? "lead" : "person",
        ownerPersonId: s.owner === "lead" ? null : ids.person(s.owner),
        isDeadline: s.deadline === true,
      })),
    })),
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// The register and the client card in the order of SPEC section 4.11.

type RegisterAnswer = ReturnType<typeof registerResponse>;
type RegisterLineAnswer = RegisterAnswer["groups"][number]["matters"][number];

function rankOf(next: StepSummary | null | undefined): number {
  if (!next?.dueOn) return 2;
  if (next.dueOn < TODAY) return 0;
  return next.dueOn === TODAY ? 1 : 2;
}

function byUrgency(a: { rank: number; due: string | null; code: string }, b: { rank: number; due: string | null; code: string }): number {
  return a.rank - b.rank || (a.rank === 0 ? (a.due ?? "").localeCompare(b.due ?? "") : 0) || matterSeq(a.code) - matterSeq(b.code);
}

export function registerInNewOrder(query: { groupBy?: "client" | "category"; categoryId?: string } = {}): RegisterAnswer {
  const base = registerResponse(query);
  const line = (l: RegisterLineAnswer) => ({ rank: rankOf(l.nextStep), due: l.nextStep?.dueOn ?? null, code: l.code });
  const groups = base.groups.map((group) => ({
    ...group,
    matters: [...group.matters].sort((a, b) => byUrgency(line(a), line(b))),
  }));
  if (base.groupBy === "client") {
    const info = (g: (typeof groups)[number]) => {
      const lines = g.matters.map(line);
      const rank = Math.min(...lines.map((l) => l.rank));
      const due = rank === 0 ? (lines.filter((l) => l.rank === 0).map((l) => l.due ?? "").sort()[0] ?? "") : "";
      return { rank, due };
    };
    groups.sort((a, b) => {
      const ia = info(a);
      const ib = info(b);
      return ia.rank - ib.rank || (ia.rank === 0 ? ia.due.localeCompare(ib.due) : 0) || compareNamesGreekFirst(a.name, b.name) || a.id.localeCompare(b.id);
    });
  } else {
    const position = (id: string) => base.categoryIndex.findIndex((c) => c.categoryId === id);
    groups.sort((a, b) => position(a.id) - position(b.id));
  }
  return {
    ...base,
    groups,
    clientsWithoutActiveMatter: [...base.clientsWithoutActiveMatter].sort((a, b) => compareNamesGreekFirst(a.name, b.name)),
  };
}

function clientCardInNewOrder(clientKey: string): ReturnType<typeof clientCardResponse> {
  const base = clientCardResponse(clientKey);
  const key = (m: (typeof base.activeMatters)[number]) => ({ rank: rankOf(m.nextStep), due: m.nextStep?.dueOn ?? null, code: m.code });
  const active = [...base.activeMatters].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    return ka.rank - kb.rank || (ka.rank === 0 ? (ka.due ?? "").localeCompare(kb.due ?? "") : 0) || b.openedOn.localeCompare(a.openedOn) || b.code.localeCompare(a.code);
  });
  return { ...base, activeMatters: active };
}

// ---------------------------------------------------------------------------------------------------------------------
// Matters opened during a test (their own model: a step may have no date yet).

interface CreatedStep {
  id: string;
  title: string;
  howNote: string | null;
  ownerPersonId: string;
  dueOn: string | null;
  isDeadline: boolean;
  anchorLabel: string | null;
  offsetValue: number;
  offsetUnit: "days" | "months";
}
interface CreatedMatter {
  key: string;
  code: string;
  year: number;
  seq: number;
  body: OpenMatterRequest;
  templateKey: string | null;
  anchorDates: Record<string, string | null>;
  steps: CreatedStep[];
  version: number;
}

// ---------------------------------------------------------------------------------------------------------------------

export interface DemoApiW2Options extends DemoApiOptions {
  /** Name of the practice that GET /me carries (default: the demo office). */
  practiceName?: string;
  /** Replaces the page of a seeded matter (by code) before it is answered; reads only. */
  pages?: Record<string, (page: MatterPageResponse) => MatterPageResponse>;
}

export interface Recorded {
  method: string;
  path: string;
  body: unknown;
}

export interface DemoApiW2 extends DemoApi {
  /** Every request with a body (and every DELETE) the page sent, in order. */
  recorded: Recorded[];
  /** Number of recorded requests of a method whose path matches. */
  count(method: string, path: RegExp | string): number;
  /** Bodies of the recorded requests of a method whose path matches, in order. */
  bodies(method: string, path: RegExp | string): unknown[];
  /** Switches the signed-in person ("MT", "NP", "TL"...). */
  setUser(key: string): void;
  /** While true an attachment upload is answered 500. */
  uploadFails: boolean;
  /** The clients, matters, events and steps the page created or changed, as the seed rows. */
  created: { clients: DemoClient[]; events: DemoEvent[]; actions: DemoAction[] };
  /** Opens a matter the way POST /matters does (a test that needs one without a form). */
  openMatter(body: OpenMatterRequest): { matterId: string; code: string };
  /** Somebody else saved the chain of a seeded matter: its version moves on and the title of its first open step changes. */
  concurrentEdit(matterCode: string, newTitle: string): void;
  /** How many times the page of a matter was requested. */
  pageReads(matterId: string): number;
}

function deepCopy<T>(value: T): T {
  return structuredClone(value);
}

function matches(path: string, pattern: RegExp | string): boolean {
  return typeof pattern === "string" ? path === pattern : pattern.test(path);
}

/** Registers the handlers of waves 1 and 2 over the demo seed. */
export function installDemoApiW2(options: DemoApiW2Options = {}): DemoApiW2 {
  const base = installDemoApi(options);
  const snapshots = {
    clients: deepCopy(CLIENTS),
    matters: deepCopy(MATTERS),
    events: deepCopy(EVENTS),
    actions: deepCopy(ACTIONS),
  };
  onTestFinished(() => {
    CLIENTS.splice(0, CLIENTS.length, ...snapshots.clients);
    MATTERS.splice(0, MATTERS.length, ...snapshots.matters);
    EVENTS.splice(0, EVENTS.length, ...snapshots.events);
    ACTIONS.splice(0, ACTIONS.length, ...snapshots.actions);
  });

  const recorded: Recorded[] = [];
  // Under jsdom the FormData and File are jsdom's own and undici writes every file part as filename="blob", so the name
  // the client gave (form.append(field, file, file.name), as the API contract carries it) is lost on the wire. The fixture
  // notes the names as they are appended and falls back to the latest one when the part says "blob".
  const appendedNames: string[] = [];
  const realAppend = FormData.prototype.append;
  FormData.prototype.append = function (this: FormData, ...args: unknown[]): void {
    const [, value, fileName] = args;
    if (typeof value === "object" && value !== null) appendedNames.push(typeof fileName === "string" ? fileName : ((value as { name?: string }).name ?? ""));
    Reflect.apply(realAppend, this, args);
  } as typeof FormData.prototype.append;
  onTestFinished(() => {
    FormData.prototype.append = realAppend;
  });
  let current = options.user === undefined ? "MT" : options.user;
  const links = new Map<string, EventLink[]>();
  const chainVersions = new Map<string, number>();
  const created: CreatedMatter[] = [];
  const reads = new Map<string, number>();
  const createdTotals = { clients: [] as DemoClient[], events: [] as DemoEvent[], actions: [] as DemoAction[] };
  let nextClient = 12;
  let nextMatterSeq = 67;
  let nextEvent = 38;
  let nextAction = 34;
  const api: DemoApiW2 = {
    ...base,
    recorded,
    count: (method, path) => recorded.filter((r) => r.method === method && matches(r.path, path)).length,
    bodies: (method, path) => recorded.filter((r) => r.method === method && matches(r.path, path)).map((r) => r.body),
    setUser: (key) => {
      current = key;
    },
    uploadFails: false,
    created: createdTotals,
    openMatter: (body) => {
      const made = openCreatedMatter(OpenMatterRequest.parse(body));
      return { matterId: ids.matter(made.key), code: made.code };
    },
    concurrentEdit: (matterCode, newTitle) => {
      const matter = matterByCode(matterCode);
      const chainName = ACTIONS.find((a) => a.m === matter.id && a.chain)?.chain as string;
      const first = ACTIONS.filter((a) => a.m === matter.id && a.chain === chainName && !a.done).sort((a, b) => (a.step ?? 0) - (b.step ?? 0))[0];
      if (first) first.t = newTitle;
      const chainId = ids.chain(matter.id, chainName);
      chainVersions.set(chainId, (chainVersions.get(chainId) ?? 1) + 1);
    },
    pageReads: (matterId) => reads.get(matterId) ?? 0,
  };

  const user = (): string => current as string;
  const guard = <T>(answer: () => T) => (current === null ? problem(401, PROBLEM_CODES.unauthenticated) : answer());
  const isAdmin = (): boolean => USERS.find((u) => u.id === current)?.admin === true;

  // ---- created matters ---------------------------------------------------------------------------------------------
  function templateOf(templateKey: string | null) {
    return templateKey ? templatesResponse().templates.find((t) => t.id === ids.template(templateKey)) : undefined;
  }

  function stepsFor(templateKey: string | null, lead: string, anchorDates: Record<string, string | null>): CreatedStep[] {
    const template = templateOf(templateKey);
    if (!template) return [];
    return instantiateTemplate(template, { openedOn: TODAY, leadPersonId: lead, anchorDates }).map((s, i) => ({
      id: guid(7, 500 + created.length * 10 + i),
      title: s.title,
      howNote: s.howNote,
      ownerPersonId: s.ownerPersonId,
      dueOn: s.dueOn,
      isDeadline: s.isDeadline,
      anchorLabel: s.anchorLabel,
      offsetValue: s.offsetValue,
      offsetUnit: s.offsetUnit,
    }));
  }

  function openCreatedMatter(body: OpenMatterRequest): CreatedMatter {
    const templateKey = body.templateId ? (TEMPLATES.find((t) => ids.template(t.id) === body.templateId)?.id ?? null) : null;
    const seq = nextMatterSeq;
    nextMatterSeq += 1;
    const made: CreatedMatter = {
      key: `m${19 + created.length}`,
      code: formatMatterCode(2026, seq),
      year: 2026,
      seq,
      body,
      templateKey,
      anchorDates: { ...(body.anchorDates ?? {}) },
      steps: stepsFor(templateKey, body.leadPersonId, body.anchorDates ?? {}),
      version: 1,
    };
    created.push(made);
    return made;
  }

  const createdOf = (matterId: string): CreatedMatter | undefined => created.find((c) => ids.matter(c.key) === matterId);

  function stepOf(made: CreatedMatter, s: CreatedStep, index: number) {
    return StepSchema.parse({
      id: s.id,
      matterId: ids.matter(made.key),
      chainId: ids.chain(made.key, templateOf(made.templateKey)?.name ?? ""),
      position: index + 1,
      title: s.title,
      howNote: s.howNote,
      ownerPersonId: s.ownerPersonId,
      dueOn: s.dueOn,
      isDeadline: s.isDeadline,
      dueSource: "template",
      anchorLabel: s.anchorLabel,
      offsetValue: s.offsetValue,
      offsetUnit: s.offsetUnit,
      status: "open",
      doneAt: null,
      doneBy: null,
      createdAt: "2026-12-14T07:00:00.000Z",
      updatedAt: "2026-12-14T07:00:00.000Z",
    });
  }

  function createdChain(made: CreatedMatter) {
    const template = templateOf(made.templateKey);
    if (!template) return null;
    return ChainSchema.parse({
      id: ids.chain(made.key, template.name),
      matterId: ids.matter(made.key),
      name: template.name,
      templateId: template.id,
      version: made.version,
      steps: made.steps.map((s, i) => stepOf(made, s, i)),
    });
  }

  function createdMatterRow(made: CreatedMatter) {
    const client = CLIENTS.find((c) => ids.client(c.id) === made.body.clientId);
    const category = CATEGORIES.find((c) => ids.category(c.id) === made.body.categoryId);
    return {
      id: ids.matter(made.key),
      code: made.code,
      year: made.year,
      seq: made.seq,
      clientId: made.body.clientId,
      categoryId: made.body.categoryId,
      templateId: made.body.templateId ?? null,
      title: made.body.title,
      status: "active" as const,
      leadPersonId: made.body.leadPersonId,
      counterparty: made.body.counterparty ?? null,
      dropboxRef: made.body.dropboxRef ?? `Πελάτες/${client?.short ?? ""}/${made.code}`,
      rateCents: null,
      openedOn: TODAY,
      closedOn: null,
      createdAt: "2026-12-14T07:00:00.000Z",
      updatedAt: "2026-12-14T07:00:00.000Z",
      categoryName: category?.name ?? "",
      templateName: templateOf(made.templateKey)?.name ?? null,
    };
  }

  function createdPage(made: CreatedMatter) {
    const client = CLIENTS.find((c) => ids.client(c.id) === made.body.clientId) as DemoClient;
    const template = templateOf(made.templateKey);
    const peopleIds = [...new Set([made.body.leadPersonId, ...(made.body.peopleIds ?? []), ...made.steps.map((s) => s.ownerPersonId)])];
    const chain = createdChain(made);
    return MatterPageResponse.parse({
      matter: createdMatterRow(made),
      client: { id: ids.client(client.id), name: client.name, shortName: client.short, dropboxRef: client.dropbox },
      people: peopleIds.flatMap((id) => {
        const key = personKeyOf(id);
        if (!key) return [];
        const p = person(key);
        return [{ id, fullName: p.fullName, initials: p.initials, kind: p.kind, active: true, roleTitle: p.roleTitle, isLead: id === made.body.leadPersonId }];
      }),
      anchorDates: (template?.anchors ?? []).map((a) => ({ label: a.label, valueOn: made.anchorDates[a.label] ?? null })),
      chains: chain ? [chain] : [],
      standaloneSteps: [],
      time: { billableMinutes: 0, nonBillableMinutes: 0, billableAmountCents: 0, eventCount: 0 },
    });
  }

  // ---- seeded matters ----------------------------------------------------------------------------------------------
  function seededPage(matterKey: string) {
    const page = deepCopy(matterPageResponse(matterKey));
    page.chains = page.chains.map((chain) => ({ ...chain, version: chainVersions.get(chain.id) ?? 1 }));
    const transform = options.pages?.[page.matter.code];
    return transform ? transform(page) : page;
  }

  function chainOf(chainId: string): { matterKey: string; name: string } | undefined {
    for (const a of ACTIONS) {
      if (a.chain && ids.chain(a.m, a.chain) === chainId) return { matterKey: a.m, name: a.chain };
    }
    return undefined;
  }

  // ---- events ------------------------------------------------------------------------------------------------------
  function timelineOf(matterKey: string) {
    const answer = timelineResponse(matterKey);
    return {
      ...answer,
      events: answer.events.map((event) => {
        const key = eventKeyOf(event.id) as string;
        const row = EVENTS.find((e) => e.id === key) as DemoEvent;
        return {
          ...event,
          links: links.get(key) ?? [],
          attachments: row.files.map((fileName, index) =>
            AttachmentSchema.parse({
              id: guid(10, num(key) * 100 + index),
              eventId: event.id,
              matterId: event.matterId,
              clientId: ids.client(MATTERS.find((m) => m.id === matterKey)?.client ?? "c1"),
              fileName,
              mimeType: "application/pdf",
              sizeBytes: 1024,
              sha256: "f".repeat(64), // fake digest
              uploadedBy: event.authorPersonId,
              createdAt: event.createdAt,
            }),
          ),
        };
      }),
    };
  }

  const timelineEventOf = (eventKey: string) => {
    const row = EVENTS.find((e) => e.id === eventKey) as DemoEvent;
    return timelineOf(row.m).events.find((e) => e.id === ids.event(eventKey)) as ReturnType<typeof timelineOf>["events"][number];
  };

  const record = async (request: Request, path: string): Promise<unknown> => {
    let body: unknown = null;
    if (!["GET", "HEAD", "DELETE"].includes(request.method)) {
      const type = request.headers.get("content-type") ?? "";
      body = type.includes("json") ? await request.clone().json().catch(() => null) : null;
    }
    recorded.push({ method: request.method, path, body });
    return body;
  };

  // ---- lookup ------------------------------------------------------------------------------------------------------
  function lookupAnswer(rawQuery: string) {
    const q = normalizeGreek(rawQuery);
    const lines = new Map<string, RegisterLineAnswer>();
    for (const group of registerResponse().groups) for (const l of group.matters) lines.set(l.id, l);
    const counts = (clientKey: string) => ({
      active: MATTERS.filter((m) => m.client === clientKey && m.status === "active").length,
      archived: MATTERS.filter((m) => m.client === clientKey && m.status === "archived").length,
    });
    const lookupClient = (c: DemoClient) => ({
      id: ids.client(c.id),
      name: c.name,
      shortName: c.short,
      city: c.city,
      activeMatterCount: counts(c.id).active,
      archivedMatterCount: counts(c.id).archived,
    });
    const lookupMatter = (m: DemoMatter) => {
      const client = CLIENTS.find((c) => c.id === m.client) as DemoClient;
      const line = lines.get(ids.matter(m.id));
      return {
        id: ids.matter(m.id),
        code: m.code,
        title: m.title,
        status: m.status,
        clientId: ids.client(client.id),
        clientName: client.name,
        clientShortName: client.short,
        categoryName: CATEGORIES.find((c) => c.id === m.cat)?.name ?? "",
        openedOn: m.opened,
        nextStep: line?.nextStep ?? null,
      };
    };
    if (q === "") {
      const latest = [...EVENTS].sort((a, b) => b.d.localeCompare(a.d) || (b.from ?? "").localeCompare(a.from ?? ""));
      const recent: string[] = [];
      for (const e of latest) {
        const clientKey = MATTERS.find((m) => m.id === e.m)?.client as string;
        if (!recent.includes(clientKey)) recent.push(clientKey);
      }
      const due = MATTERS.filter((m) => m.status === "active")
        .map((m) => ({ m, next: lines.get(ids.matter(m.id))?.nextStep }))
        .filter((x) => x.next?.dueOn && x.next.dueOn <= TODAY)
        .sort((a, b) => (a.next?.dueOn ?? "").localeCompare(b.next?.dueOn ?? "") || matterSeq(a.m.code) - matterSeq(b.m.code))
        .slice(0, 4);
      return LookupResponse.parse({
        businessDate: TODAY,
        mode: "recent",
        clients: recent.slice(0, 4).map((key) => lookupClient(CLIENTS.find((c) => c.id === key) as DemoClient)),
        matters: due.map((x) => lookupMatter(x.m)),
      });
    }
    const clients = CLIENTS.filter((c) => normalizeGreek(`${c.name} ${c.short}`).includes(q))
      .sort((a, b) => {
        const sa = normalizeGreek(a.name).startsWith(q) || normalizeGreek(a.short).startsWith(q) ? 0 : 1;
        const sb = normalizeGreek(b.name).startsWith(q) || normalizeGreek(b.short).startsWith(q) ? 0 : 1;
        return sa - sb || compareNamesGreekFirst(a.name, b.name);
      })
      .slice(0, 5);
    const matters = MATTERS.filter((m) => {
      const client = CLIENTS.find((c) => c.id === m.client) as DemoClient;
      const category = CATEGORIES.find((c) => c.id === m.cat)?.name ?? "";
      return normalizeGreek(`${m.code} ${m.title} ${client.name} ${client.short} ${category}`).includes(q);
    })
      .sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active") || b.opened.localeCompare(a.opened))
      .slice(0, 6);
    return LookupResponse.parse({
      businessDate: TODAY,
      mode: "search",
      clients: clients.map(lookupClient),
      matters: matters.map(lookupMatter),
    });
  }

  /** The client rows of a lookup answer carry the client's next step: the earliest dated open step among its active matters (SPEC section 4.7). */
  function withClientSteps(answer: ReturnType<typeof lookupAnswer>) {
    const steps = new Map<string, StepSummary[]>();
    for (const group of registerResponse().groups) {
      for (const line of group.matters) {
        if (line.nextStep?.dueOn) steps.set(line.clientId, [...(steps.get(line.clientId) ?? []), line.nextStep]);
      }
    }
    const earliest = (clientId: string): StepSummary | null =>
      [...(steps.get(clientId) ?? [])].sort((a, b) => (a.dueOn ?? "").localeCompare(b.dueOn ?? "") || a.matterCode.localeCompare(b.matterCode))[0] ?? null;
    return { ...answer, clients: answer.clients.map((c) => ({ ...c, nextStep: earliest(c.id) })) };
  }

  // ---- handlers ----------------------------------------------------------------------------------------------------
  server.use(
    http.get(`${API}/me`, () =>
      guard(() => {
        const me = meResponse(user(), options.firstLogin ?? false);
        return HttpResponse.json(options.practiceName ? { ...me, practice: { ...me.practice, name: options.practiceName } } : me);
      }),
    ),
    http.get(`${API}/today`, ({ request }) =>
      guard(() => {
        const scope = new URL(request.url).searchParams.get("scope") === "me" ? "me" : "office";
        return HttpResponse.json(todayResponse(base.state, scope, user()));
      }),
    ),
    http.get(`${API}/register`, ({ request }) =>
      guard(() => {
        const query = new URL(request.url).searchParams;
        return HttpResponse.json(
          registerInNewOrder({
            groupBy: query.get("groupBy") === "category" ? "category" : "client",
            ...(query.get("categoryId") ? { categoryId: query.get("categoryId") as string } : {}),
          }),
        );
      }),
    ),
    http.get(`${API}/business-date`, () => guard(() => HttpResponse.json({ businessDate: TODAY }))),
    http.post(`${API}/me/ready-seen`, () => new HttpResponse(null, { status: 204 })),
    http.get(`${API}/templates`, ({ request }) =>
      guard(() => HttpResponse.json(templatesResponse(new URL(request.url).searchParams.get("categoryId") ?? undefined))),
    ),
    http.get(`${API}/lookup`, ({ request }) => guard(() => HttpResponse.json(withClientSteps(lookupAnswer(new URL(request.url).searchParams.get("q") ?? ""))))),
    http.get(`${API}/clients/duplicates`, ({ request }) =>
      guard(() => {
        const name = new URL(request.url).searchParams.get("name") ?? "";
        const hits = CLIENTS.filter((c) => isPossibleDuplicate(name, { name: c.name, shortName: c.short })).slice(0, 3);
        return HttpResponse.json(
          ClientDuplicatesResponse.parse({
            clients: hits.map((c) => ({
              id: ids.client(c.id),
              name: c.name,
              shortName: c.short,
              city: c.city,
              matterCount: MATTERS.filter((m) => m.client === c.id).length,
            })),
          }),
        );
      }),
    ),
    http.get(`${API}/clients`, () =>
      guard(() =>
        HttpResponse.json(
          ClientListResponse.parse({
            clients: [...CLIENTS]
              .sort((a, b) => compareNamesGreekFirst(a.name, b.name))
              .map((c) => ({
                id: ids.client(c.id),
                name: c.name,
                shortName: c.short,
                type: CLIENT_TYPE_KEY[c.type] ?? "natural",
                city: c.city,
                activeMatterCount: MATTERS.filter((m) => m.client === c.id && m.status === "active").length,
                archivedMatterCount: MATTERS.filter((m) => m.client === c.id && m.status === "archived").length,
              })),
          }),
        ),
      ),
    ),
    http.post(`${API}/clients`, async ({ request }) => {
      const raw = await record(request, "/clients");
      return guard(() => {
        const body = CreateClientRequest.parse(raw);
        const parts = body.name.trim().split(/\s+/);
        const key = `c${nextClient}`;
        nextClient += 1;
        const row: DemoClient = {
          id: key,
          name: body.name,
          short: body.type === "natural" || body.type === undefined ? (parts.at(-1) as string) : (parts[0] as string),
          type: CLIENT_TYPE_LABEL[body.type ?? "natural"] as string,
          afm: body.taxId ?? "",
          city: body.city ?? "",
          contact: body.contactName ?? "",
          phone: body.phone ?? "",
          email: body.email ?? "",
          dropbox: body.dropboxRef ?? "",
          since: "2026",
        };
        CLIENTS.push(row);
        createdTotals.clients.push(row);
        return HttpResponse.json(clientRow(row), { status: 201 });
      });
    }),
    http.patch(`${API}/clients/:clientId`, async ({ params, request }) => {
      const raw = await record(request, `/clients/${String(params.clientId)}`);
      return guard(() => {
        const key = clientKeyOf(String(params.clientId));
        const row = CLIENTS.find((c) => c.id === key);
        if (!row) return problem(404, PROBLEM_CODES.notFound);
        const parsed = UpdateClientRequest.safeParse(raw);
        if (!parsed.success) return problem(400, PROBLEM_CODES.validation);
        const body = parsed.data;
        if (body.name !== undefined) row.name = body.name;
        if (body.phone !== undefined) row.phone = body.phone ?? "";
        if (body.email !== undefined) row.email = body.email ?? "";
        if (body.city !== undefined) row.city = body.city ?? "";
        if (body.taxId !== undefined) row.afm = body.taxId ?? "";
        if (body.contactName !== undefined) row.contact = body.contactName ?? "";
        if (body.dropboxRef !== undefined) row.dropbox = body.dropboxRef ?? "";
        return HttpResponse.json(clientRow(row));
      });
    }),
    http.get(`${API}/clients/:clientId`, ({ params }) =>
      guard(() => {
        const key = clientKeyOf(String(params.clientId));
        return key ? HttpResponse.json(clientCardInNewOrder(key)) : problem(404, PROBLEM_CODES.notFound);
      }),
    ),
    http.get(`${API}/matters/next-code`, () =>
      guard(() => HttpResponse.json(NextCodeResponse.parse({ code: formatMatterCode(2026, nextMatterSeq), year: 2026, seq: nextMatterSeq }))),
    ),
    http.post(`${API}/matters`, async ({ request }) => {
      const raw = await record(request, "/matters");
      return guard(() => {
        const parsed = OpenMatterRequest.safeParse(raw);
        if (!parsed.success) return problem(400, PROBLEM_CODES.validation);
        const made = openCreatedMatter(parsed.data);
        return HttpResponse.json(MatterOpenedResponse.parse({ matter: createdMatterRow(made), chain: createdChain(made) }), { status: 201 });
      });
    }),
    http.put(`${API}/matters/:matterId/anchor-dates`, async ({ params, request }) => {
      const raw = await record(request, `/matters/${String(params.matterId)}/anchor-dates`);
      return guard(() => {
        const made = createdOf(String(params.matterId));
        const parsed = SetAnchorDatesRequest.safeParse(raw);
        if (!made || !parsed.success) return problem(made ? 400 : 404, made ? PROBLEM_CODES.validation : PROBLEM_CODES.notFound);
        made.anchorDates = { ...made.anchorDates, ...parsed.data.anchorDates };
        const fresh = stepsFor(made.templateKey, made.body.leadPersonId, made.anchorDates);
        made.steps = made.steps.map((s, i) => (s.anchorLabel && fresh[i] ? { ...s, dueOn: fresh[i].dueOn } : s));
        return HttpResponse.json(createdPage(made));
      });
    }),
    http.put(`${API}/matters/:matterId/chains/:chainId/steps`, async ({ params, request }) => {
      const raw = await record(request, `/matters/${String(params.matterId)}/chains/${String(params.chainId)}/steps`);
      return guard(() => {
        const found = chainOf(String(params.chainId));
        const parsed = ReplaceChainStepsRequest.safeParse(raw);
        if (!found || !parsed.success) return problem(found ? 400 : 404, found ? PROBLEM_CODES.validation : PROBLEM_CODES.notFound);
        const chainId = String(params.chainId);
        if ((chainVersions.get(chainId) ?? 1) !== parsed.data.version) return problem(409, PROBLEM_CODES.chainStale);
        const inChain = ACTIONS.filter((a) => a.m === found.matterKey && a.chain === found.name);
        const open = inChain.filter((a) => !a.done).sort((a, b) => (a.step ?? 0) - (b.step ?? 0));
        const positions = open.map((a) => a.step ?? 0);
        const highest = Math.max(...inChain.map((a) => a.step ?? 0));
        const keep = new Set(parsed.data.steps.map((s) => (s.id ? actionKeyOf(s.id) : undefined)));
        for (const gone of open.filter((a) => !keep.has(a.id))) ACTIONS.splice(ACTIONS.indexOf(gone), 1);
        parsed.data.steps.forEach((input, index) => {
          const position = positions[index] ?? highest + (index - positions.length + 1);
          const existing = input.id ? ACTIONS.find((a) => a.id === actionKeyOf(input.id as string)) : undefined;
          const owner = personKeyOf(input.ownerPersonId) ?? "MT";
          if (existing) {
            existing.t = input.title;
            existing.who = owner;
            existing.due = input.dueOn ?? existing.due;
            existing.step = position;
            existing.deadline = input.isDeadline;
          } else {
            const added: DemoAction = { id: `a${nextAction}`, m: found.matterKey, t: input.title, who: owner, due: input.dueOn ?? TODAY, chain: found.name, step: position, of: position, deadline: input.isDeadline };
            nextAction += 1;
            ACTIONS.push(added);
            createdTotals.actions.push(added);
          }
        });
        chainVersions.set(chainId, parsed.data.version + 1);
        const chain = seededPage(found.matterKey).chains.find((c) => c.id === chainId);
        return HttpResponse.json(ChainSchema.parse(chain));
      });
    }),
    http.post(`${API}/matters/:matterId/actions`, async ({ params, request }) => {
      const raw = await record(request, `/matters/${String(params.matterId)}/actions`);
      return guard(() => {
        const key = matterKeyOf(String(params.matterId));
        const parsed = CreateActionRequest.safeParse(raw);
        if (!key || !parsed.success || !parsed.data.dueOn) return problem(key ? 400 : 404, key ? PROBLEM_CODES.validation : PROBLEM_CODES.notFound);
        const added: DemoAction = { id: `a${nextAction}`, m: key, t: parsed.data.title, who: personKeyOf(parsed.data.ownerPersonId) ?? "MT", due: parsed.data.dueOn, deadline: parsed.data.isDeadline };
        nextAction += 1;
        ACTIONS.push(added);
        createdTotals.actions.push(added);
        return HttpResponse.json(step(added), { status: 201 });
      });
    }),
    http.patch(`${API}/matters/:matterId`, async ({ params, request }) => {
      const raw = await record(request, `/matters/${String(params.matterId)}`);
      return guard(() => {
        const key = matterKeyOf(String(params.matterId));
        const row = MATTERS.find((m) => m.id === key);
        const parsed = UpdateMatterRequest.safeParse(raw);
        if (!row || !parsed.success) return problem(row ? 400 : 404, row ? PROBLEM_CODES.validation : PROBLEM_CODES.notFound);
        const body = parsed.data;
        if (body.title !== undefined) row.title = body.title;
        if (body.counterparty !== undefined) row.counter = body.counterparty ?? undefined;
        if (body.leadPersonId !== undefined) row.lead = personKeyOf(body.leadPersonId) ?? row.lead;
        if (body.peopleIds !== undefined) {
          row.people = [...new Set([row.lead, ...body.peopleIds.map((id) => personKeyOf(id)).filter((k): k is string => Boolean(k))])];
        }
        return HttpResponse.json(seededPage(row.id));
      });
    }),
    http.get(`${API}/matters/:matterId/events`, ({ params }) =>
      guard(() => {
        const made = createdOf(String(params.matterId));
        if (made) return HttpResponse.json({ events: [], nextCursor: null });
        const key = matterKeyOf(String(params.matterId));
        return key ? HttpResponse.json(timelineOf(key)) : problem(404, PROBLEM_CODES.notFound);
      }),
    ),
    http.post(`${API}/matters/:matterId/events`, async ({ params, request }) => {
      const raw = await record(request, `/matters/${String(params.matterId)}/events`);
      return guard(() => {
        const key = matterKeyOf(String(params.matterId));
        if (!key) return problem(404, PROBLEM_CODES.notFound);
        const parsed = CreateEventRequest.safeParse(raw);
        if (!parsed.success) return problem(400, PROBLEM_CODES.validation);
        const body = parsed.data;
        const author = body.authorPersonId ? (personKeyOf(body.authorPersonId) ?? user()) : user();
        const row: DemoEvent = {
          id: `e${nextEvent}`,
          m: key,
          d: body.occurredOn,
          ...(body.startTime ? { from: body.startTime } : {}),
          ...(body.endTime ? { to: body.endTime } : {}),
          by: author,
          kind: KIND_LABEL_BY_KEY[body.kind ?? "note"] as string,
          bill: isExternalKey(author) ? false : (body.billable ?? true),
          note: body.note,
          files: [],
        };
        nextEvent += 1;
        EVENTS.push(row);
        createdTotals.events.push(row);
        links.set(
          row.id,
          (body.links ?? []).map((link, index) => {
            const url = typeof link === "string" ? link : link.url;
            return { id: guid(13, num(row.id) * 10 + index), url, label: typeof link === "string" ? null : (link.label ?? null), kind: inferLinkKind(url) };
          }),
        );
        let nextStep: ReturnType<typeof step> | null = null;
        if (body.nextStep?.dueOn) {
          const added: DemoAction = { id: `a${nextAction}`, m: key, t: body.nextStep.title, who: personKeyOf(body.nextStep.ownerPersonId) ?? "MT", due: body.nextStep.dueOn, deadline: body.nextStep.isDeadline ?? false };
          nextAction += 1;
          ACTIONS.push(added);
          createdTotals.actions.push(added);
          nextStep = step(added);
        }
        let completedStep: ReturnType<typeof step> | null = null;
        if (body.completeActionId) {
          const doneKey = actionKeyOf(body.completeActionId);
          const action = ACTIONS.find((a) => a.id === doneKey);
          if (action) {
            base.state.completed.add(action.id);
            completedStep = step(action, true);
          }
        }
        return HttpResponse.json(EventCreatedResponse.parse({ event: timelineEventOf(row.id), nextStep, completedStep }), { status: 201 });
      });
    }),
    http.patch(`${API}/events/:eventId`, async ({ params, request }) => {
      const raw = await record(request, `/events/${String(params.eventId)}`);
      return guard(() => {
        const key = eventKeyOf(String(params.eventId));
        const row = EVENTS.find((e) => e.id === key);
        if (!row) return problem(404, PROBLEM_CODES.notFound);
        if (!isAdmin() && row.by !== user()) return problem(403, PROBLEM_CODES.forbidden);
        const parsed = UpdateEventRequest.safeParse(raw);
        if (!parsed.success) return problem(400, PROBLEM_CODES.validation);
        const body = parsed.data;
        if (body.note !== undefined) row.note = body.note;
        if (body.occurredOn !== undefined) row.d = body.occurredOn;
        if (body.kind !== undefined) row.kind = KIND_LABEL_BY_KEY[body.kind] as string;
        if (body.billable !== undefined) row.bill = body.billable;
        if (body.startTime !== undefined) {
          if (body.startTime) row.from = body.startTime;
          else delete row.from;
        }
        if (body.endTime !== undefined) {
          if (body.endTime) row.to = body.endTime;
          else delete row.to;
        }
        return HttpResponse.json(TimelineEventSchema.parse(timelineEventOf(row.id)));
      });
    }),
    http.delete(`${API}/events/:eventId`, async ({ params, request }) => {
      await record(request, `/events/${String(params.eventId)}`);
      return guard(() => {
        const key = eventKeyOf(String(params.eventId));
        const row = EVENTS.find((e) => e.id === key);
        if (!row) return problem(404, PROBLEM_CODES.notFound);
        if (!isAdmin() && row.by !== user()) return problem(403, PROBLEM_CODES.forbidden);
        EVENTS.splice(EVENTS.indexOf(row), 1);
        return new HttpResponse(null, { status: 204 });
      });
    }),
    http.post(`${API}/events/:eventId/attachments`, async ({ params, request }) => {
      await record(request, `/events/${String(params.eventId)}/attachments`);
      return guard(async () => {
        const key = eventKeyOf(String(params.eventId));
        const row = EVENTS.find((e) => e.id === key);
        if (!row) return problem(404, PROBLEM_CODES.notFound);
        if (api.uploadFails) return problem(500, PROBLEM_CODES.internal);
        const text = new TextDecoder().decode(await request.clone().arrayBuffer().catch(() => new ArrayBuffer(0)));
        const sentName = /filename="([^"]+)"/.exec(text)?.[1];
        const fileName = (sentName && sentName !== "blob" ? sentName : appendedNames.at(-1)) || "αρχείο.pdf";
        row.files.push(fileName);
        const index = row.files.length - 1;
        return HttpResponse.json(
          AttachmentSchema.parse({
            id: guid(10, num(row.id) * 100 + index),
            eventId: ids.event(row.id),
            matterId: ids.matter(row.m),
            clientId: ids.client(MATTERS.find((m) => m.id === row.m)?.client ?? "c1"),
            fileName,
            mimeType: "application/pdf",
            sizeBytes: 1024,
            sha256: "f".repeat(64), // fake digest
            uploadedBy: ids.person(user()),
            createdAt: "2026-12-14T08:00:00.000Z",
          }),
          { status: 201 },
        );
      });
    }),
    http.delete(`${API}/attachments/:attachmentId`, async ({ request }) => {
      await record(request, new URL(request.url).pathname);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(`${API}/matters/:matterId`, ({ params }) =>
      guard(() => {
        const id = String(params.matterId);
        reads.set(id, (reads.get(id) ?? 0) + 1);
        const made = createdOf(id);
        if (made) return HttpResponse.json(createdPage(made));
        const key = matterKeyOf(id);
        return key ? HttpResponse.json(seededPage(key)) : problem(404, PROBLEM_CODES.notFound);
      }),
    ),
  );

  function clientRow(row: DemoClient) {
    const card = clientCardResponse(row.id).client;
    return ClientSchema.parse(card);
  }

  return api;
}


/** Records every request the page sends while the test runs (any method, any route, handled or not). */
export function watchRequests(): { count(method: string, path: RegExp | string): number } {
  const seen: { method: string; path: string }[] = [];
  const listener = ({ request }: { request: Request }): void => {
    seen.push({ method: request.method, path: new URL(request.url).pathname });
  };
  server.events.on("request:start", listener);
  onTestFinished(() => {
    server.events.removeListener("request:start", listener);
  });
  return { count: (method, path) => seen.filter((r) => r.method === method && matches(r.path, path)).length };
}
