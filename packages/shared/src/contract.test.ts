import { describe, expect, it } from "vitest";
import type { z } from "zod";
import {
  CalendarFeedParams,
  CalendarQuery,
  CategoryListResponse,
  CategorySchema,
  ClientDuplicatesQuery,
  IDEMPOTENCY_HEADER,
  IDEMPOTENCY_TTL_HOURS,
  IdempotencyKey,
  newIdempotencyKey,
  CreateActionRequest,
  CreateCategoryRequest,
  CreateClientRequest,
  CreateEventRequest,
  DeleteClientRequest,
  InviteUserRequest,
  LookupQuery,
  OpenMatterRequest,
  BusinessDateResponse,
  LookupResponse,
  MAX_STORED_CENTS,
  RecordPaymentRequest,
  PROBLEM_CODES,
  ProblemSchema,
  QuickTimeRequest,
  RecordInvoiceRequest,
  RegisterQuery,
  ReplaceChainStepsRequest,
  SaveExternalRequest,
  SaveTemplateRequest,
  TimelineQuery,
  TodayQuery,
  UpdateEventRequest,
  UpdateMatterRequest,
  UpdateUserRequest,
} from "./index.js";

const ID = "00000000-0000-4000-8000-000000000001";
const ID2 = "00000000-0000-4000-8000-000000000002";

function paths(schema: z.ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

const validEvent = { occurredOn: "2026-12-14", note: "Τηλεφώνημα" };
const validClient = { name: "Ελπίδα Νικολαΐδου" };
const validMatter = { clientId: ID, categoryId: ID, title: "Αποδοχή κληρονομιάς — Χ", leadPersonId: ID2 };
const validStep = { title: "Βήμα", ownerPersonId: ID, dueOn: "2026-12-18" };
const validTemplate = {
  categoryId: ID,
  name: "Σύσταση Ι.Κ.Ε.",
  anchors: [{ label: "Ημερομηνία επίδοσης" }],
  steps: [
    { title: "a", offsetValue: 5, offsetUnit: "days", ownerMode: "lead" },
    { title: "b", anchorLabel: "Ημερομηνία επίδοσης", offsetValue: 1, offsetUnit: "months", ownerMode: "lead", isDeadline: true },
  ],
};

describe("request schemas are strict", () => {
  it("accepts and drops steps on a new matter (the one declared exception) and refuses rates where no rate is defined", () => {
    expect(OpenMatterRequest.safeParse(validMatter).success).toBe(true);
    expect(OpenMatterRequest.safeParse({ ...validMatter, steps: [] }).success).toBe(true);
    expect(OpenMatterRequest.safeParse({ ...validMatter, steps: [{ title: "x" }], extra: 1 }).success).toBe(false);
    expect(OpenMatterRequest.safeParse({ ...validMatter, rateCents: 1 }).success).toBe(false);
    expect(CreateEventRequest.safeParse({ ...validEvent, rateCents: 1 }).success).toBe(false);
    expect(CreateClientRequest.safeParse({ ...validClient, id: ID }).success).toBe(false);
  });

  it("accepts rates where the route defines them (permission is checked by the API)", () => {
    expect(UpdateMatterRequest.safeParse({ rateCents: 18_000 }).success).toBe(true);
    expect(UpdateMatterRequest.safeParse({ rateCents: null }).success).toBe(true);
    expect(UpdateEventRequest.safeParse({ rateCents: 12_500 }).success).toBe(true);
  });
});

describe("events", () => {
  it("applies defaults", () => {
    expect(CreateEventRequest.parse(validEvent)).toMatchObject({ kind: "note", billable: true });
  });

  it("names the field of each invalid entry", () => {
    expect(paths(CreateEventRequest, { ...validEvent, note: "" })).toEqual(["note"]);
    expect(paths(CreateEventRequest, { ...validEvent, startTime: "10:30", endTime: "10:30" })).toEqual(["endTime"]);
    expect(paths(CreateEventRequest, { ...validEvent, startTime: "10:30" })).toEqual(["endTime"]);
    expect(paths(CreateEventRequest, { ...validEvent, endTime: "10:30" })).toEqual(["startTime"]);
    expect(paths(CreateEventRequest, { ...validEvent, occurredOn: "2026-02-31" })).toEqual(["occurredOn"]);
    expect(paths(CreateEventRequest, { ...validEvent, startTime: "24:00", endTime: "24:30" })).toEqual(["startTime", "endTime"]);
  });

  it("accepts a range of 1 to 1 439 minutes or no times", () => {
    expect(paths(CreateEventRequest, { ...validEvent, startTime: "10:15", endTime: "10:30" })).toEqual([]);
    expect(paths(CreateEventRequest, { ...validEvent, startTime: "00:00", endTime: "23:59" })).toEqual([]);
    expect(paths(CreateEventRequest, { ...validEvent, startTime: null, endTime: null })).toEqual([]);
  });

  it("limits links to ten allowed URLs", () => {
    const link = { url: "https://www.dropbox.com/s/x" };
    expect(paths(CreateEventRequest, { ...validEvent, links: Array(10).fill(link) })).toEqual([]);
    expect(paths(CreateEventRequest, { ...validEvent, links: Array(11).fill(link) })).toEqual(["links"]);
    expect(paths(CreateEventRequest, { ...validEvent, links: [{ url: "javascript:alert(1)" }] })).toEqual(["links.0.url"]);
  });

  it("validates the next step together with the entry", () => {
    expect(paths(CreateEventRequest, { ...validEvent, nextStep: { ...validStep, isDeadline: true } })).toEqual([]);
    expect(paths(CreateEventRequest, { ...validEvent, nextStep: { ...validStep, ownerPersonId: "nope" } })).toEqual([
      "nextStep.ownerPersonId",
    ]);
  });

  it("checks a partial update only when both times are sent", () => {
    expect(paths(UpdateEventRequest, { startTime: "11:00" })).toEqual([]);
    expect(paths(UpdateEventRequest, { startTime: "11:00", endTime: "10:00" })).toEqual(["endTime"]);
  });
});

describe("field limits", () => {
  const cases: Array<[string, z.ZodType, Record<string, unknown>, string, number]> = [
    ["event note", CreateEventRequest, validEvent, "note", 10_000],
    ["matter title", OpenMatterRequest, validMatter, "title", 300],
    ["step title", CreateActionRequest, validStep, "title", 300],
    ["step how note", CreateActionRequest, validStep, "howNote", 1_000],
    ["client name", CreateClientRequest, validClient, "name", 200],
    ["client short name", CreateClientRequest, validClient, "shortName", 60],
    ["counterparty", OpenMatterRequest, validMatter, "counterparty", 300],
    ["contact name", CreateClientRequest, validClient, "contactName", 300],
    ["role title", SaveExternalRequest, { fullName: "Μαρίνα Κώστα" }, "roleTitle", 300],
    ["phone", CreateClientRequest, validClient, "phone", 60],
    ["city", CreateClientRequest, validClient, "city", 60],
    ["dropbox reference", CreateClientRequest, validClient, "dropboxRef", 500],
    ["invoice number", RecordInvoiceRequest, { clientId: ID, issuedOn: "2026-12-14", netCents: 1 }, "externalNumber", 40],
    ["category name", CreateCategoryRequest, { groupName: "Εμπορικό" }, "name", 120],
    ["template name", SaveTemplateRequest, validTemplate, "name", 120],
    ["lookup query", LookupQuery, {}, "q", 100],
  ];

  it.each(cases)("%s: the maximum passes and one more character fails on that field", (_label, schema, base, field, max) => {
    expect(paths(schema, { ...base, [field]: "x".repeat(max) })).toEqual([]);
    expect(paths(schema, { ...base, [field]: "x".repeat(max + 1) })).toEqual([field]);
  });

  it("email: 254 characters pass, 255 fail", () => {
    const at = "@example.org";
    expect(paths(CreateClientRequest, { ...validClient, email: "a".repeat(254 - at.length) + at })).toEqual([]);
    expect(paths(CreateClientRequest, { ...validClient, email: "a".repeat(255 - at.length) + at })).toEqual(["email"]);
    expect(paths(CreateClientRequest, { ...validClient, email: "abc" })).toEqual(["email"]);
  });

  it("tax id: exactly nine digits", () => {
    expect(paths(CreateClientRequest, { ...validClient, taxId: "123456789" })).toEqual([]);
    for (const bad of ["12345", "12345678", "1234567890", "12345678a"]) {
      expect(paths(CreateClientRequest, { ...validClient, taxId: bad })).toEqual(["taxId"]);
    }
  });

  it("link URL: 2 048 characters pass, 2 049 fail", () => {
    const prefix = "https://example.org/";
    const ok = { ...validEvent, links: [{ url: prefix + "a".repeat(2_048 - prefix.length) }] };
    const long = { ...validEvent, links: [{ url: prefix + "a".repeat(2_049 - prefix.length) }] };
    expect(paths(CreateEventRequest, ok)).toEqual([]);
    expect(paths(CreateEventRequest, long)).toContain("links.0.url");
  });

  it("template: at most 30 steps and 5 named dates, and steps only name existing dates", () => {
    const step = { title: "s", offsetValue: 1, offsetUnit: "days", ownerMode: "lead" };
    expect(paths(SaveTemplateRequest, { ...validTemplate, anchors: [], steps: Array(30).fill(step) })).toEqual([]);
    expect(paths(SaveTemplateRequest, { ...validTemplate, anchors: [], steps: Array(31).fill(step) })).toEqual(["steps"]);
    const anchors = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `d${i}` }));
    expect(paths(SaveTemplateRequest, { ...validTemplate, anchors: anchors(5), steps: [step] })).toEqual([]);
    expect(paths(SaveTemplateRequest, { ...validTemplate, anchors: anchors(6), steps: [step] })).toEqual(["anchors"]);
    expect(paths(SaveTemplateRequest, { ...validTemplate, anchors: [] })).toEqual(["steps.1.anchorLabel"]);
    expect(paths(SaveTemplateRequest, { ...validTemplate, steps: [{ ...step, ownerMode: "person" }] })).toEqual([
      "steps.0.ownerPersonId",
    ]);
  });
});

describe("queries", () => {
  it("coerces and bounds the timeline page size", () => {
    expect(TimelineQuery.parse({})).toEqual({ limit: 50 });
    expect(TimelineQuery.parse({ limit: "100" })).toEqual({ limit: 100 });
    expect(paths(TimelineQuery, { limit: "101" })).toEqual(["limit"]);
    expect(paths(TimelineQuery, { limit: "0" })).toEqual(["limit"]);
  });

  it("defaults scope, grouping and the lookup query", () => {
    expect(TodayQuery.parse({})).toEqual({ scope: "office" });
    expect(RegisterQuery.parse({})).toEqual({ groupBy: "client" });
    expect(LookupQuery.parse({})).toEqual({ q: "" });
    expect(paths(TodayQuery, { scope: "all" })).toEqual(["scope"]);
  });

  it("limits the calendar range to 62 days", () => {
    expect(paths(CalendarQuery, { from: "2026-12-01", to: "2026-12-31" })).toEqual([]);
    expect(paths(CalendarQuery, { from: "2026-11-30", to: "2027-01-30" })).toEqual([]);
    expect(paths(CalendarQuery, { from: "2026-12-01", to: "2027-02-01" })).toEqual(["to"]);
    expect(paths(CalendarQuery, { from: "2026-12-02", to: "2026-12-01" })).toEqual(["to"]);
  });

  it("accepts any feed token string so a malformed one can answer 404", () => {
    for (const token of ["x", "a".repeat(500), "abc%2Fdef"]) expect(CalendarFeedParams.safeParse({ token }).success).toBe(true);
  });

  it("validates the remaining small requests", () => {
    expect(QuickTimeRequest.safeParse({ minutes: 15 }).success).toBe(true);
    expect(QuickTimeRequest.safeParse({ minutes: 30 }).success).toBe(true);
    expect(paths(QuickTimeRequest, { minutes: 20 })).toEqual(["minutes"]);
    expect(paths(ClientDuplicatesQuery, {})).toEqual(["name"]);
    expect(paths(DeleteClientRequest, { confirmName: "" })).toEqual(["confirmName"]);
    expect(InviteUserRequest.parse({ fullName: "Γιώργος Δήμου", email: "g@example.org" })).toMatchObject({
      defaultRateCents: 0,
      isAdmin: false,
    });
    expect(paths(ReplaceChainStepsRequest, { version: 4, steps: [{ ...validStep, isDeadline: false }] })).toEqual([]);
    expect(paths(ReplaceChainStepsRequest, { version: 4, steps: [{ ...validStep, isDeadline: false, status: "done" }] })).toEqual([
      "steps.0",
    ]);
  });
});

describe("free text in request schemas", () => {
  const issuesAt = (schema: z.ZodType, value: unknown) => {
    const result = schema.safeParse(value);
    return result.success ? [] : result.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
  };

  it("lets null and an absent key through, and judges an empty string by the field's own minimum", () => {
    expect(issuesAt(CreateClientRequest, { ...validClient, shortName: null })).toEqual([]);
    expect(issuesAt(CreateClientRequest, validClient)).toEqual([]);
    expect(issuesAt(CreateClientRequest, { ...validClient, shortName: "" })).toEqual([]);
    expect(issuesAt(CreateClientRequest, { name: "" }).map((issue) => issue.path)).toEqual(["name"]);
    expect(issuesAt(CreateClientRequest, { name: "" })[0]?.message).not.toBe("control-character");
    expect(issuesAt(LookupQuery, {})).toEqual([]);
  });

  it("checks the text as sent, so a trailing line break in a one-line field is refused rather than trimmed away", () => {
    expect(issuesAt(CreateClientRequest, { name: "Ελπίδα\n" })).toEqual([{ path: "name", message: "control-character" }]);
    expect(CreateClientRequest.parse({ name: "  Ελπίδα  " }).name).toBe("Ελπίδα");
  });

  it("accepts a multi-line invoice note and the step note of a template, and refuses a line break in their titles", () => {
    const invoice = { clientId: ID, externalNumber: "Α-1", issuedOn: "2026-12-14", netCents: 100 };
    expect(issuesAt(RecordInvoiceRequest, { ...invoice, note: "α\r\nβ\tγ" })).toEqual([]);
    expect(issuesAt(RecordInvoiceRequest, { ...invoice, externalNumber: "Α\n1" })).toEqual([{ path: "externalNumber", message: "control-character" }]);
    const step = validTemplate.steps[0] as Record<string, unknown>;
    expect(issuesAt(SaveTemplateRequest, { ...validTemplate, steps: [{ ...step, howNote: "α\nβ" }] })).toEqual([]);
    expect(issuesAt(SaveTemplateRequest, { ...validTemplate, anchors: [{ label: "α\u0000" }] }).map((issue) => issue.message)).toContain(
      "control-character",
    );
  });

  it("refuses a control character in a named-date label of a new matter", () => {
    const anchorDates = { "α\u0001β": "2026-12-14" };
    expect(issuesAt(OpenMatterRequest, { ...validMatter, anchorDates }).map((issue) => issue.message)).toContain("control-character");
  });

  it("applies the one-line rule to the initials of a user and of an external associate", () => {
    const user = { fullName: "Νέος Χρήστης", email: "nea@office.example.test" };
    expect(issuesAt(InviteUserRequest, { ...user, initials: "Ν\u0000" })).toEqual([{ path: "initials", message: "control-character" }]);
    expect(issuesAt(UpdateUserRequest, { initials: "Ν\tΧ" })).toEqual([{ path: "initials", message: "control-character" }]);
    expect(issuesAt(SaveExternalRequest, { fullName: "Μαρίνα Κώστα", initials: "Μ\ud800" })).toEqual([{ path: "initials", message: "encoding" }]);
    expect(SaveExternalRequest.parse({ fullName: "Μαρίνα Κώστα", initials: " ΜΚ " }).initials).toBe("ΜΚ");
  });

  it("leaves texts with a format of their own to that format: the delete confirmation and the timeline cursor", () => {
    expect(issuesAt(DeleteClientRequest, { confirmName: "α\u0000" })).toEqual([]);
    expect(issuesAt(TimelineQuery, { cursor: "abc" })).toEqual([]);
  });

  it("never puts the offending text in the issue", () => {
    const result = CreateEventRequest.safeParse({ ...validEvent, note: "ιδιωτικό\u0000κείμενο" });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).not.toContain("ιδιωτικό");
  });
});

describe("invoice amounts fit the integer money columns", () => {
  const invoice = { clientId: ID, externalNumber: "Α-1", issuedOn: "2026-12-14" };
  const errorsOf = (schema: z.ZodType, value: unknown) => {
    const result = schema.safeParse(value);
    return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join(".")}:${issue.message}`);
  };

  it("accepts the largest net whose gross fits at the default 24 % and refuses one cent more on netCents", () => {
    expect(errorsOf(RecordInvoiceRequest, { ...invoice, netCents: 1_731_841_651 })).toEqual([]);
    expect(errorsOf(RecordInvoiceRequest, { ...invoice, netCents: 1_731_841_652 })).toEqual(["netCents:amount.too-large"]);
  });

  it("bounds the net by the VAT rate sent: 1 073 741 823 at 100 %, the column maximum itself at 0 %", () => {
    expect(errorsOf(RecordInvoiceRequest, { ...invoice, netCents: 1_073_741_823, vatRateBp: 10_000 })).toEqual([]);
    expect(errorsOf(RecordInvoiceRequest, { ...invoice, netCents: 1_073_741_824, vatRateBp: 10_000 })).toEqual(["netCents:amount.too-large"]);
    expect(errorsOf(RecordInvoiceRequest, { ...invoice, netCents: MAX_STORED_CENTS, vatRateBp: 0 })).toEqual([]);
    expect(errorsOf(RecordInvoiceRequest, { ...invoice, netCents: MAX_STORED_CENTS + 1, vatRateBp: 0 })).toEqual(["netCents:amount.too-large"]);
  });

  it("refuses a payment larger than the integer column with the same code", () => {
    expect(errorsOf(RecordPaymentRequest, { receivedOn: "2026-12-14", amountCents: MAX_STORED_CENTS })).toEqual([]);
    expect(errorsOf(RecordPaymentRequest, { receivedOn: "2026-12-14", amountCents: MAX_STORED_CENTS + 1 })).toEqual(["amountCents:amount.too-large"]);
  });

  it("bounds every stored rate of a request at the integer column with amount.too-large, and keeps the zod code below the minimum", () => {
    const user = { fullName: "Νέος Χρήστης", email: "nea@office.example.test" };
    const cases: Array<[z.ZodType, Record<string, unknown>, string]> = [
      [InviteUserRequest, user, "defaultRateCents"],
      [UpdateUserRequest, {}, "defaultRateCents"],
      [UpdateEventRequest, {}, "rateCents"],
      [UpdateMatterRequest, {}, "rateCents"],
    ];
    for (const [schema, base, field] of cases) {
      expect(errorsOf(schema, { ...base, [field]: MAX_STORED_CENTS }), field).toEqual([]);
      expect(errorsOf(schema, { ...base, [field]: MAX_STORED_CENTS + 1 }), field).toEqual([`${field}:amount.too-large`]);
      expect(errorsOf(schema, { ...base, [field]: -1 }).map((e) => e.split(":")[0]), field).toEqual([field]);
      expect(errorsOf(schema, { ...base, [field]: -1 }), field).not.toContain(`${field}:amount.too-large`);
    }
    expect(errorsOf(RecordInvoiceRequest, { ...invoice, netCents: 0 })).not.toContain("netCents:amount.too-large");
  });
});

describe("wave 3 additions", () => {
  it("adds the business-date answer and the next step of a lookup client", () => {
    expect(BusinessDateResponse.parse({ businessDate: "2026-12-14" })).toEqual({ businessDate: "2026-12-14" });
    const client = { id: ID, name: "Π", shortName: null, city: null, activeMatterCount: 0, archivedMatterCount: 0, nextStep: null };
    expect(LookupResponse.parse({ businessDate: "2026-12-14", mode: "recent", clients: [client], matters: [] }).clients[0]?.nextStep).toBeNull();
  });

  it("keeps every problem code distinct", () => {
    const values = Object.values(PROBLEM_CODES);
    expect(new Set(values).size).toBe(values.length);
  });

  it("names the admin conflict codes that people and templates answer as field errors", () => {
    expect(PROBLEM_CODES.personDuplicateEmail).toBe("person.duplicate-email");
    expect(PROBLEM_CODES.templateDuplicateName).toBe("template.duplicate-name");
  });
});

describe("wave 4 additions", () => {
  const key = (value: string) => IdempotencyKey.safeParse(value).success;

  it("refuses an empty key, a line break, a comma, a dot and non-ASCII letters", () => {
    expect(key("")).toBe(false);
    expect(key("abcdefgh\nijklmnop")).toBe(false);
    expect(key("abcdefghijklmnop\n")).toBe(false);
    expect(key("abcdefgh,ijklmnop")).toBe(false);
    expect(key("abcdefgh.ijklmnop")).toBe(false);
    expect(key("abcdefghéijklmnop")).toBe(false);
    expect(key("abcdefgh\tijklmnop")).toBe(false);
  });

  it("accepts the boundaries of the key format and every allowed character class", () => {
    expect(key("A".repeat(16))).toBe(true);
    expect(key("z".repeat(64))).toBe(true);
    expect(key("0123456789-_AZaz")).toBe(true);
  });

  it("makes keys from crypto.randomUUID in the UUID shape", () => {
    expect(newIdempotencyKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(IDEMPOTENCY_HEADER).toBe("Idempotency-Key");
    expect(IDEMPOTENCY_TTL_HOURS).toBe(24);
  });

  it("names the four wave 4 problem codes and keeps them distinct from the rest", () => {
    expect(PROBLEM_CODES.idempotencyKeyInvalid).toBe("idempotency.key-invalid");
    expect(PROBLEM_CODES.idempotencyKeyReused).toBe("idempotency.key-reused");
    expect(PROBLEM_CODES.personRemoved).toBe("person.removed");
    expect(PROBLEM_CODES.mailFailed).toBe("mail.failed");
  });

  it("requires a whole, non-negative matter count on a category and on a category list", () => {
    const category = { id: ID, name: "Κληρονομικό", groupName: "Αστικό", sortOrder: 1, archived: true };
    expect(paths(CategorySchema, { ...category, matterCount: 3 })).toEqual([]);
    expect(paths(CategorySchema, category)).toEqual(["matterCount"]);
    expect(paths(CategorySchema, { ...category, matterCount: -1 })).toEqual(["matterCount"]);
    expect(paths(CategorySchema, { ...category, matterCount: 1.5 })).toEqual(["matterCount"]);
    expect(paths(CategorySchema, { ...category, matterCount: null })).toEqual(["matterCount"]);
    expect(paths(CategoryListResponse, { categories: [category] })).toEqual(["categories.0.matterCount"]);
  });
});

describe("problem details", () => {
  it("describes an error answer", () => {
    const problem = {
      type: "about:blank",
      title: "Conflict",
      status: 409,
      code: "matter.archived",
      requestId: "req-1",
      errors: [{ path: "name", code: "too_big" }],
    };
    expect(ProblemSchema.parse(problem)).toEqual(problem);
    expect(ProblemSchema.safeParse({ ...problem, requestId: undefined }).success).toBe(false);
  });
});
