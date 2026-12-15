// Wave 3 acceptance tests of the shared package (SPEC §4.4, §5.2, §5.4, ADR-31): the twelve problem codes, the business-date
// route, the next step of a lookup client, the one legal-date function and the one free-text rule. New exports are read from
// the package namespace, so a missing export fails an assertion, not an import.
import { describe, expect, it } from "vitest";
import type { ZodType } from "zod";
import * as shared from "@nomodesk/shared";
import {
  ChainStepInput,
  ClientDuplicatesQuery,
  CreateActionRequest,
  CreateCategoryRequest,
  CreateClientRequest,
  CreateEventRequest,
  InviteUserRequest,
  LookupQuery,
  LookupResponse,
  OpenMatterRequest,
  PROBLEM_CODES,
  RecordInvoiceRequest,
  ReplaceChainStepsRequest,
  SaveExternalRequest,
  SaveTemplateRequest,
  UpdateActionRequest,
  UpdateCategoryRequest,
  UpdateClientRequest,
  UpdateEventRequest,
  UpdateMatterRequest,
  UpdateUserRequest,
  instantiateTemplate,
} from "@nomodesk/shared";

const ID = "11111111-1111-4111-8111-111111111111";
const ID2 = "22222222-2222-4222-8222-222222222222";
const ID3 = "33333333-3333-4333-8333-333333333333";
const DAY = "2026-12-14";

const exported = (name: string): unknown => (shared as Record<string, unknown>)[name];

// --- The contract of wave 3 ---------------------------------------------------------------------------------------------

const MOVED_CODES: Record<string, string> = {
  chainStepUnknown: "chain.step-unknown",
  chainStepDuplicate: "chain.step-duplicate",
  chainStepDone: "chain.step-done",
  personUnknown: "person.unknown",
  personNotUser: "person.not-user",
  matterLeadRequired: "matter.lead-required",
  categoryArchived: "category.archived",
  templateArchived: "template.archived",
  templateCategoryMismatch: "template.category-mismatch",
  eventStepOtherMatter: "event.step-other-matter",
  eventQuickConflict: "event.quick-conflict",
  uploadConflict: "upload.conflict",
};

const step = {
  id: ID, matterId: ID2, matterCode: "Φ-2026/041", title: "Βήμα δοκιμής", dueOn: "2026-12-11", isDeadline: false, anchorLabel: null,
  ownerPersonId: ID3, ownerName: "Νίκος Παπαδάκης", ownerInitials: "ΝΠ", chainPosition: null, chainLength: null,
};
const lookupClient = { id: ID, name: "Δοκιμαστικός Πελάτης", shortName: null, city: null, activeMatterCount: 1, archivedMatterCount: 0 };
const lookup = (client: Record<string, unknown>) => ({ businessDate: DAY, mode: "search", clients: [client], matters: [] });

describe("AC-CONTRACT-4: the contract of wave 3", () => {
  it("AC-CONTRACT-4: PROBLEM_CODES holds the twelve codes that waves 1 and 2 answered from module constants, with their old values", () => {
    const codes = PROBLEM_CODES as Record<string, string | undefined>;
    for (const [key, value] of Object.entries(MOVED_CODES)) expect(codes[key], `PROBLEM_CODES.${key}`).toBe(value);
  });

  it("AC-CONTRACT-4: routes.businessDate is GET /business-date for a signed-in user and answers BusinessDateResponse, which accepts a date and refuses {}", () => {
    const entry = (shared.routes as Record<string, unknown>).businessDate as
      | { method?: string; path?: string; auth?: string; response?: ZodType }
      | undefined;
    expect(entry, "routes.businessDate").toBeDefined();
    expect(entry?.method).toBe("GET");
    expect(entry?.path).toBe("/business-date");
    expect(entry?.auth).toBe("user");
    const schema = exported("BusinessDateResponse") as ZodType | undefined;
    expect(schema, "BusinessDateResponse is exported").toBeDefined();
    expect(entry?.response, "the route answers BusinessDateResponse").toBe(schema);
    expect(schema?.safeParse({ businessDate: "2026-12-14" }).success, "a date").toBe(true);
    expect(schema?.safeParse({}).success, "no date").toBe(false);
    expect(schema?.safeParse({ businessDate: "2026-02-31" }).success, "an impossible date").toBe(false);
  });

  it("AC-CONTRACT-4: LookupResponse refuses a client without nextStep and accepts one with nextStep null or a step", () => {
    expect(LookupResponse.safeParse(lookup(lookupClient)).success, "client without nextStep").toBe(false);
    expect(LookupResponse.safeParse(lookup({ ...lookupClient, nextStep: null })).success, "nextStep null").toBe(true);
    expect(LookupResponse.safeParse(lookup({ ...lookupClient, nextStep: step })).success, "nextStep a step").toBe(true);
  });
});

// --- One legal-date function -------------------------------------------------------------------------------------------

type OffsetUnit = "days" | "months";
interface StepRule {
  offsetValue: number | null;
  offsetUnit: OffsetUnit | null;
  isDeadline: boolean;
}
type DueFromAnchor = (step: StepRule, base: string | null) => string | null;

const dueFromAnchor = (): DueFromAnchor => {
  const fn = exported("dueFromAnchor");
  expect(typeof fn, "dueFromAnchor is exported by @nomodesk/shared").toBe("function");
  return fn as DueFromAnchor;
};

/** mulberry32: a small seeded generator, so the 200 combinations are the same on every run. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");
const DAYS_IN_MONTH = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

describe("AC-DOM-15: one legal-date function", () => {
  it("AC-DOM-15: dueFromAnchor gives the dates of the table for month clamping, weekend rolling, a deadline, a null base and a null offset", () => {
    const due = dueFromAnchor();
    const deadlineMonth = (value: number): StepRule => ({ offsetValue: value, offsetUnit: "months", isDeadline: true });
    const table: Array<{ name: string; step: StepRule; base: string | null; expected: string | null }> = [
      { name: "deadline +1 month on 2026-01-31", step: deadlineMonth(1), base: "2026-01-31", expected: "2026-02-28" },
      { name: "deadline +1 month on 2028-01-31", step: deadlineMonth(1), base: "2028-01-31", expected: "2028-02-29" },
      { name: "deadline +12 months on 2028-02-29", step: deadlineMonth(12), base: "2028-02-29", expected: "2029-02-28" },
      { name: "ordinary +4 days on 2026-07-14 (Saturday 18/07 rolled)", step: { offsetValue: 4, offsetUnit: "days", isDeadline: false }, base: "2026-07-14", expected: "2026-07-20" },
      { name: "deadline +4 days on 2026-07-14 (never rolled)", step: { offsetValue: 4, offsetUnit: "days", isDeadline: true }, base: "2026-07-14", expected: "2026-07-18" },
      { name: "a null base", step: { offsetValue: 4, offsetUnit: "days", isDeadline: false }, base: null, expected: null },
      { name: "a null offset value", step: { offsetValue: null, offsetUnit: "days", isDeadline: false }, base: "2026-07-14", expected: null },
    ];
    for (const row of table) expect(due(row.step, row.base), row.name).toBe(row.expected);
  });

  it("AC-DOM-15: for 200 generated combinations every due date of instantiateTemplate equals dueFromAnchor of the same step and base", () => {
    const due = dueFromAnchor();
    const random = seeded(20261214);
    const pick = (n: number) => Math.floor(random() * n);
    let compared = 0;
    for (let i = 0; i < 200; i += 1) {
      const year = 2024 + pick(6);
      const month = 1 + pick(12);
      const base = `${pad(year, 4)}-${pad(month)}-${pad(1 + pick(DAYS_IN_MONTH(year, month)))}`;
      const unit: OffsetUnit = pick(2) === 0 ? "days" : "months";
      const rule: StepRule = { offsetValue: pick(unit === "days" ? 400 : 40), offsetUnit: unit, isDeadline: pick(2) === 0 };
      const anchored = pick(2) === 0;
      const template = {
        anchors: [{ label: "Ημερομηνία δοκιμής" }],
        steps: [{
          title: "Βήμα δοκιμής", offsetValue: rule.offsetValue as number, offsetUnit: unit, ownerMode: "lead" as const,
          isDeadline: rule.isDeadline, anchorLabel: anchored ? "Ημερομηνία δοκιμής" : null,
        }],
      };
      const anchorDates: Record<string, string | null> = anchored ? { "Ημερομηνία δοκιμής": base } : {};
      const input = { openedOn: anchored ? "2020-01-01" : base, leadPersonId: ID, anchorDates };
      const [instantiated] = instantiateTemplate(template, input);
      expect(instantiated?.dueOn, `${base} ${rule.offsetValue} ${unit} deadline=${rule.isDeadline} anchored=${anchored}`).toBe(due(rule, base));
      compared += 1;
    }
    expect(compared).toBe(200);
  });
});

// --- One rule for free text --------------------------------------------------------------------------------------------

type TextFault = (text: string, options: { multiline: boolean }) => "control-character" | "encoding" | null;

interface TextField {
  label: string;
  schema: ZodType;
  /** The request with every required field valid. */
  base: Record<string, unknown>;
  /** Property path inside the request, e.g. ["note"] or ["links", 0, "url"]. */
  at: Array<string | number>;
  multiline?: boolean;
  /** Wraps the text into the value of the field (a link url needs to stay a url). */
  wrap?: (text: string) => string;
}

const client = { name: "Δοκιμαστικός Πελάτης" };
const matter = { clientId: ID, categoryId: ID2, title: "Φάκελος δοκιμής", leadPersonId: ID3 };
const action = { title: "Βήμα δοκιμής", ownerPersonId: ID3, dueOn: null };
const event = { occurredOn: DAY, note: "Σημείωση δοκιμής" };
const eventWithLink = { ...event, links: [{ url: "https://example.test/a", label: "Σύνδεσμος" }] };
const external = { fullName: "Μαρίνα Κώστα" };
const category = { name: "Ενοχικό", groupName: "Αστικό" };
const invoice = { clientId: ID, externalNumber: "Α-0001", issuedOn: DAY, netCents: 1000 };
const template = {
  categoryId: ID, name: "Πρότυπο δοκιμής", anchors: [],
  steps: [{ title: "Βήμα προτύπου", offsetValue: 1, offsetUnit: "days", ownerMode: "lead" }],
};
const chain = { version: 1, steps: [{ title: "Βήμα αλυσίδας", ownerPersonId: ID3, dueOn: null, isDeadline: false }] };
const url = (text: string) => `https://example.test/${text}`;

const FIELDS: TextField[] = [
  { label: "event note", schema: CreateEventRequest, base: event, at: ["note"], multiline: true },
  { label: "event note (edit)", schema: UpdateEventRequest, base: {}, at: ["note"], multiline: true },
  { label: "link url", schema: CreateEventRequest, base: eventWithLink, at: ["links", 0, "url"], wrap: url },
  { label: "link label", schema: CreateEventRequest, base: eventWithLink, at: ["links", 0, "label"] },
  { label: "link url (edit)", schema: UpdateEventRequest, base: { links: eventWithLink.links }, at: ["links", 0, "url"], wrap: url },
  { label: "link label (edit)", schema: UpdateEventRequest, base: { links: eventWithLink.links }, at: ["links", 0, "label"] },
  { label: "next step title of an entry", schema: CreateEventRequest, base: { ...event, nextStep: action }, at: ["nextStep", "title"] },
  { label: "next step how note of an entry", schema: CreateEventRequest, base: { ...event, nextStep: action }, at: ["nextStep", "howNote"], multiline: true },
  { label: "matter title", schema: OpenMatterRequest, base: matter, at: ["title"] },
  { label: "matter counterparty", schema: OpenMatterRequest, base: matter, at: ["counterparty"] },
  { label: "matter dropbox reference", schema: OpenMatterRequest, base: matter, at: ["dropboxRef"] },
  { label: "matter title (edit)", schema: UpdateMatterRequest, base: {}, at: ["title"] },
  { label: "matter counterparty (edit)", schema: UpdateMatterRequest, base: {}, at: ["counterparty"] },
  { label: "matter dropbox reference (edit)", schema: UpdateMatterRequest, base: {}, at: ["dropboxRef"] },
  { label: "step title", schema: CreateActionRequest, base: action, at: ["title"] },
  { label: "step how note", schema: CreateActionRequest, base: action, at: ["howNote"], multiline: true },
  { label: "step title (edit)", schema: UpdateActionRequest, base: {}, at: ["title"] },
  { label: "step how note (edit)", schema: UpdateActionRequest, base: {}, at: ["howNote"], multiline: true },
  { label: "chain step title", schema: ReplaceChainStepsRequest, base: chain, at: ["steps", 0, "title"] },
  { label: "chain step how note", schema: ReplaceChainStepsRequest, base: chain, at: ["steps", 0, "howNote"], multiline: true },
  { label: "chain step title (one step)", schema: ChainStepInput, base: chain.steps[0] as Record<string, unknown>, at: ["title"] },
  { label: "client name", schema: CreateClientRequest, base: client, at: ["name"] },
  { label: "client short name", schema: CreateClientRequest, base: client, at: ["shortName"] },
  { label: "client city", schema: CreateClientRequest, base: client, at: ["city"] },
  { label: "client contact name", schema: CreateClientRequest, base: client, at: ["contactName"] },
  { label: "client phone", schema: CreateClientRequest, base: client, at: ["phone"] },
  { label: "client dropbox reference", schema: CreateClientRequest, base: client, at: ["dropboxRef"] },
  { label: "client name (edit)", schema: UpdateClientRequest, base: {}, at: ["name"] },
  { label: "client short name (edit)", schema: UpdateClientRequest, base: {}, at: ["shortName"] },
  { label: "client city (edit)", schema: UpdateClientRequest, base: {}, at: ["city"] },
  { label: "client contact name (edit)", schema: UpdateClientRequest, base: {}, at: ["contactName"] },
  { label: "client phone (edit)", schema: UpdateClientRequest, base: {}, at: ["phone"] },
  { label: "client dropbox reference (edit)", schema: UpdateClientRequest, base: {}, at: ["dropboxRef"] },
  { label: "role title of an external associate", schema: SaveExternalRequest, base: external, at: ["roleTitle"] },
  { label: "role title of an invited user", schema: InviteUserRequest, base: { fullName: "Νέος Χρήστης", email: "nea@office.example.test" }, at: ["roleTitle"] },
  { label: "role title of a user (edit)", schema: UpdateUserRequest, base: {}, at: ["roleTitle"] },
  { label: "invoice external number", schema: RecordInvoiceRequest, base: invoice, at: ["externalNumber"] },
  { label: "invoice note", schema: RecordInvoiceRequest, base: invoice, at: ["note"], multiline: true },
  { label: "category name", schema: CreateCategoryRequest, base: category, at: ["name"] },
  { label: "category name (edit)", schema: UpdateCategoryRequest, base: {}, at: ["name"] },
  { label: "template name", schema: SaveTemplateRequest, base: template, at: ["name"] },
  { label: "template step title", schema: SaveTemplateRequest, base: template, at: ["steps", 0, "title"] },
  { label: "template step how note", schema: SaveTemplateRequest, base: template, at: ["steps", 0, "howNote"], multiline: true },
  { label: "lookup query", schema: LookupQuery, base: {}, at: ["q"] },
  { label: "duplicate-hint name", schema: ClientDuplicatesQuery, base: {}, at: ["name"] },
];

/** A copy of `base` with `value` set at `at`. */
function withValue(base: Record<string, unknown>, at: Array<string | number>, value: unknown): Record<string, unknown> {
  const copy = structuredClone(base);
  let node = copy as Record<string | number, unknown>;
  at.slice(0, -1).forEach((key, i) => {
    const next = at[i + 1] as string | number;
    node[key] ??= typeof next === "number" ? [] : {};
    node = node[key] as Record<string | number, unknown>;
  });
  node[at[at.length - 1] as string | number] = value;
  return copy;
}

interface Issue {
  path: PropertyKey[];
  message: string;
  code?: string;
  params?: { code?: string };
}

/** The text an issue reports: its message (the convention of the contract) or an explicit code parameter. */
const reports = (issue: Issue, code: string) => issue.message === code || issue.params?.code === code;

function issuesOf(schema: ZodType, value: unknown): Issue[] {
  const result = schema.safeParse(value);
  return result.success ? [] : (result.error.issues as unknown as Issue[]);
}

const joined = (path: PropertyKey[]) => path.map(String).join(".");

const CONTROLS = [
  ["U+0000", "\u0000"], ["U+0007", "\u0007"], ["U+001B", "\u001b"], ["U+007F", "\u007f"],
] as const;

describe("AC-LIM-2: one rule for free text", () => {
  it.each(FIELDS)("AC-LIM-2: $label refuses U+0000, U+0007, U+001B, U+007F and a lone surrogate by name, and treats tab and line breaks by its kind", (field) => {
    const wrap = field.wrap ?? ((text: string) => text);
    const path = field.at.join(".");
    const parse = (text: string) => issuesOf(field.schema, withValue(field.base, field.at, wrap(text)));
    const refusal = (text: string, code: string) => parse(text).filter((issue) => joined(issue.path) === path && reports(issue, code));

    expect(parse("abcd"), `${field.label}: a plain text is accepted`).toEqual([]);
    for (const [name, char] of CONTROLS) {
      expect(refusal(`ab${char}cd`, "control-character"), `${field.label}: ${name} reports control-character at ${path}`).not.toHaveLength(0);
    }
    expect(refusal("ab\ud800cd", "encoding"), `${field.label}: a lone surrogate reports encoding at ${path}`).not.toHaveLength(0);

    if (field.multiline) {
      const lines = "Πρώτη γραμμή\tμε στηλοθέτη\nΔεύτερη γραμμή\r\nΤρίτη γραμμή";
      expect(parse(lines), `${field.label}: three lines with U+0009, U+000A and U+000D U+000A are accepted`).toEqual([]);
    } else {
      for (const [name, char] of [["U+0009", "\t"], ["U+000A", "\n"]] as const) {
        expect(refusal(`ab${char}cd`, "control-character"), `${field.label}: ${name} reports control-character at ${path}`).not.toHaveLength(0);
      }
    }
  });

  it("AC-LIM-2: the event note accepts a text of 10 000 characters with an emoji", () => {
    const longNote = `${"α".repeat(9_998)}😀`;
    expect(longNote.length).toBe(10_000);
    expect(issuesOf(CreateEventRequest, { ...event, note: longNote })).toEqual([]);
    // The rule is only worth having when it is the shared one: the function itself is exported.
    const fault = exported("textFault") as TextFault | undefined;
    expect(typeof fault, "textFault is exported by @nomodesk/shared").toBe("function");
    expect(fault?.(longNote, { multiline: true })).toBeNull();
    expect(fault?.("a\u0000b", { multiline: true })).toBe("control-character");
    expect(fault?.("a\ud800b", { multiline: false })).toBe("encoding");
    expect(fault?.("a\tb", { multiline: false })).toBe("control-character");
    expect(fault?.("a\tb\nc", { multiline: true })).toBeNull();
  });
});
