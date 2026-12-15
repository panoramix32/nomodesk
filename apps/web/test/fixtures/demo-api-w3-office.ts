// Wave 3 mocked API for the office screens: everything of waves 1 and 2 and of administration (installAdminApi) plus
// the routes the calendar, the iCal panel, Οικονομικά and the entry edit form call: GET /calendar, the three
// /me/calendar-feed routes, GET /finance/statement, GET and POST /invoices, POST /invoices/:id/payments, and, for the
// timeline, links and files that survive an edit (PATCH /events/:id with `links`, DELETE /attachments/:id). The finance
// figures are computed from the demo seed and from the recorded invoices below (SPEC section 9), never typed in: a payment
// changes the next statement. State survives between calls inside a test, the seed arrays this file changes are put
// back when the test ends (by the layers below it), and every answer is parsed with the shared schema of its route.
import {
  AttachmentSchema,
  CalendarFeedCreated,
  CalendarFeedStatus,
  CalendarQuery,
  CalendarResponse,
  FinanceStatementResponse,
  InvoiceListResponse,
  InvoiceSchema,
  PROBLEM_CODES,
  RecordInvoiceRequest,
  RecordPaymentRequest,
  TimelineEventSchema,
  TodayActionSchema,
  UpdateEventRequest,
  grossCents,
  inferLinkKind,
  invoiceStatus,
  type EventLink,
  type EventSummary,
  type Invoice,
} from "@nomodesk/shared";
import { http, HttpResponse } from "msw";
import { server } from "../setup/server";
import { ACTIONS, CLIENTS, EVENTS, MATTERS, TODAY, USERS } from "./demo-data";
import type { DemoAction, DemoEvent } from "./demo-data";
import { API, ids, personInitials, personName, problem, step, timelineResponse } from "./demo-api";
import { compareNamesGreekFirst } from "./demo-api-w2";
import { installAdminApi, type AdminApi, type AdminApiOptions } from "./demo-api-w3-admin";

function guid(kind: number, n: number): string {
  return `${kind.toString(16).padStart(8, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}
const num = (key: string): number => Number(key.slice(1));

// ---------------------------------------------------------------------------------------------------------------------
// The recorded invoices of the seed (SPEC section 9): the 7 invoices of the prototype with their payments plus the 4 older
// paid ones, so that six months of receipts exist. Net cents; VAT 24 %.

interface SeedInvoice {
  number: string;
  issuedOn: string;
  clientKey: string;
  netCents: number;
  payments: { receivedOn: string; amountCents: number }[];
}
const paidInFull = (netCents: number, receivedOn: string) => [{ receivedOn, amountCents: grossCents(netCents, 2400) }];

const SEED_INVOICES: SeedInvoice[] = [
  { number: "Α-0407", issuedOn: "2026-12-10", clientKey: "c2", netCents: 80_000, payments: [] },
  { number: "Α-0405", issuedOn: "2026-12-05", clientKey: "c7", netCents: 450_000, payments: [{ receivedOn: "2026-12-11", amountCents: 200_000 }] },
  { number: "Α-0401", issuedOn: "2026-11-30", clientKey: "c3", netCents: 248_000, payments: [] },
  { number: "Α-0398", issuedOn: "2026-11-30", clientKey: "c1", netCents: 310_000, payments: paidInFull(310_000, "2026-12-09") },
  { number: "Α-0392", issuedOn: "2026-10-31", clientKey: "c1", netCents: 290_000, payments: paidInFull(290_000, "2026-11-20") },
  { number: "Α-0389", issuedOn: "2026-10-31", clientKey: "c4", netCents: 120_000, payments: paidInFull(120_000, "2026-11-12") },
  { number: "Α-0379", issuedOn: "2026-10-15", clientKey: "c8", netCents: 65_000, payments: paidInFull(65_000, "2026-10-28") },
  { number: "Α-0371", issuedOn: "2026-09-30", clientKey: "c7", netCents: 1_030_000, payments: paidInFull(1_030_000, "2026-10-14") },
  { number: "Α-0364", issuedOn: "2026-08-31", clientKey: "c1", netCents: 915_000, payments: paidInFull(915_000, "2026-09-15") },
  { number: "Α-0358", issuedOn: "2026-07-31", clientKey: "c3", netCents: 340_000, payments: paidInFull(340_000, "2026-08-13") },
  { number: "Α-0352", issuedOn: "2026-06-30", clientKey: "c1", netCents: 790_000, payments: paidInFull(790_000, "2026-07-14") },
];

const MONTHS_OF_LEDGER = ["2026-10", "2026-11", "2026-12"];
const MONTHS_OF_RECEIPTS = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
const CURRENT_MONTH = "2026-12";
/** Matter rate override of the seed (SPEC section 9): Φ-2026/045 at 180 € per hour. */
const MATTER_RATE_CENTS: Record<string, number> = { m14: 18_000 };

/** The instant the demo day starts: 14/12/2026 09:00 in Athens. */
const NOW = "2026-12-14T07:00:00.000Z";

// ---------------------------------------------------------------------------------------------------------------------
// Calendar rows built from the seed (the same shapes GET /today uses).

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

const matterOf = (key: string) => MATTERS.find((m) => m.id === key)!;
const clientOf = (key: string) => CLIENTS.find((c) => c.id === key)!;

function chainLengthOf(a: DemoAction): number | null {
  if (!a.chain) return null;
  const chain = ACTIONS.filter((x) => x.m === a.m && x.chain === a.chain);
  return Math.max(chain.length, ...chain.map((x) => x.step ?? 0));
}

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function eventSummary(e: DemoEvent): EventSummary {
  const matter = matterOf(e.m);
  const client = clientOf(matter.client);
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
    createdAt: new Date(`${e.d}T${e.from ?? "12:00"}:00+02:00`).toISOString(),
  };
}

const isExternal = (key: string): boolean => key.startsWith("x");
const monthOf = (iso: string): string => iso.slice(0, 7);

// ---------------------------------------------------------------------------------------------------------------------

export interface OfficeApi extends AdminApi {
  /** The invoices the API holds, newest issue date first. */
  invoices(): Invoice[];
  /** The URL the iCal feed was created with (the only place a test can read it), or null without a feed. */
  feedUrl(): string | null;
  /** True while a feed exists. */
  feedActive(): boolean;
  /** While true `DELETE /attachments/:id` is answered 500. */
  removalFails: boolean;
  /**
   * Adds the entry of the entry-edit criteria to Φ-2026/033, written by MT today: with `links` the link
   * https://www.dropbox.com/s/abc/ektesi.pdf, with `files` the files ektesi.pdf and apofasi.pdf (both by default). Returns its ids.
   */
  seedEntry(options?: { links?: boolean; files?: boolean }): { eventId: string; matterId: string };
  /** The `from..to` of every GET /calendar the API answered, in order. */
  calendarRanges(): string[];
  /** Entries made with +15′ and +30′ this session: the matter code, the day (always the business date) and the minutes. */
  quickLogged(): { matterCode: string; occurredOn: string; minutes: number }[];
}

export interface OfficeApiOptions extends AdminApiOptions {
  /** Starts with an active iCal feed (as if MT had created one on an earlier day). */
  feedActive?: boolean;
}

export const FEED_TOKEN = "tok-test-not-a-secret";
export const FEED_URL = `${API}/ical/${FEED_TOKEN}/nomodesk.ics`;
export const ENTRY_NOTE = "Σημείωση για τον έλεγχο των συνδέσμων και των αρχείων.";
export const ENTRY_LINK = "https://www.dropbox.com/s/abc/ektesi.pdf";

/** Registers the handlers of waves 1 to 3 (administration included) and, over them, the office routes. */
export function installOfficeApi(options: OfficeApiOptions = {}): OfficeApi {
  const base = installAdminApi(options);
  let current: string | null = options.user === undefined ? "MT" : options.user;
  const guard = (answer: () => Response): Response => (current === null ? problem(401, PROBLEM_CODES.unauthenticated) : answer());
  const isAdmin = (): boolean => USERS.find((u) => u.id === current)?.admin === true;
  const note = async (request: Request): Promise<unknown> => {
    let body: unknown = null;
    if (!["GET", "HEAD", "DELETE"].includes(request.method)) body = await request.clone().json().catch(() => null);
    base.recorded.push({ method: request.method, path: new URL(request.url).pathname, body });
    return body;
  };

  // ---- invoices ----------------------------------------------------------------------------------------------------
  const invoiceRows: Invoice[] = SEED_INVOICES.map((seed, index) => {
    const id = guid(14, index + 1);
    const gross = grossCents(seed.netCents, 2400);
    const payments = seed.payments.map((p, at) => ({
      id: guid(16, (index + 1) * 10 + at),
      invoiceId: id,
      receivedOn: p.receivedOn,
      amountCents: p.amountCents,
      createdAt: `${p.receivedOn}T09:00:00.000Z`,
    }));
    const paid = payments.reduce((total, p) => total + p.amountCents, 0);
    return InvoiceSchema.parse({
      id,
      clientId: ids.client(seed.clientKey),
      clientName: clientOf(seed.clientKey).name,
      clientShortName: clientOf(seed.clientKey).short,
      externalNumber: seed.number,
      issuedOn: seed.issuedOn,
      netCents: seed.netCents,
      vatRateBp: 2400,
      grossCents: gross,
      paidCents: paid,
      status: invoiceStatus(paid, gross),
      note: null,
      payments,
      createdAt: `${seed.issuedOn}T09:00:00.000Z`,
    });
  });
  let nextInvoice = 100;
  let nextPayment = 1000;
  const sortedInvoices = (): Invoice[] =>
    [...invoiceRows].sort((a, b) => b.issuedOn.localeCompare(a.issuedOn) || b.externalNumber.localeCompare(a.externalNumber));
  const refresh = (invoice: Invoice): void => {
    invoice.paidCents = invoice.payments.reduce((total, p) => total + p.amountCents, 0);
    invoice.status = invoiceStatus(invoice.paidCents, invoice.grossCents);
  };

  const billableCents = (e: DemoEvent): number => {
    const rate = MATTER_RATE_CENTS[e.m] ?? (USERS.find((u) => u.id === e.by)?.rate ?? 0) * 100;
    return Math.floor((minutesOf(e) * rate + 30) / 60);
  };
  const isBillable = (e: DemoEvent): boolean => e.bill && !isExternal(e.by);

  function statement() {
    const timeIn = (month: string, clientKey?: string) => {
      const events = EVENTS.filter((e) => isBillable(e) && monthOf(e.d) === month && (!clientKey || matterOf(e.m).client === clientKey));
      return {
        month,
        billableMinutes: events.reduce((total, e) => total + minutesOf(e), 0),
        billableAmountCents: events.reduce((total, e) => total + billableCents(e), 0),
      };
    };
    const clientKeys = [...new Set(EVENTS.filter((e) => isBillable(e) && MONTHS_OF_LEDGER.includes(monthOf(e.d))).map((e) => matterOf(e.m).client))];
    const clients = clientKeys
      .map((key) => clientOf(key))
      .sort((a, b) => compareNamesGreekFirst(a.name, b.name))
      .map((client) => ({
        clientId: ids.client(client.id),
        clientName: client.name,
        clientShortName: client.short,
        months: MONTHS_OF_LEDGER.map((month) => timeIn(month, client.id)),
        invoices: sortedInvoices()
          .filter((i) => i.clientId === ids.client(client.id) && MONTHS_OF_LEDGER.includes(monthOf(i.issuedOn)))
          .map((i) => ({ id: i.id, externalNumber: i.externalNumber, issuedOn: i.issuedOn, grossCents: i.grossCents, status: i.status })),
      }));
    const received = (month: string): number =>
      invoiceRows.flatMap((i) => i.payments).filter((p) => monthOf(p.receivedOn) === month).reduce((total, p) => total + p.amountCents, 0);
    const december = timeIn(CURRENT_MONTH);
    return FinanceStatementResponse.parse({
      month: CURRENT_MONTH,
      current: {
        billableMinutes: december.billableMinutes,
        billableAmountCents: december.billableAmountCents,
        nonBillableMinutes: EVENTS.filter((e) => !isBillable(e) && monthOf(e.d) === CURRENT_MONTH).reduce((total, e) => total + minutesOf(e), 0),
        receiptsCents: received(CURRENT_MONTH),
        outstandingGrossCents: invoiceRows.reduce((total, i) => total + (i.grossCents - i.paidCents), 0),
      },
      ledger: { months: MONTHS_OF_LEDGER, totals: MONTHS_OF_LEDGER.map((month) => timeIn(month)), clients },
      receipts: MONTHS_OF_RECEIPTS.map((month) => ({ month, cents: received(month), partial: month === CURRENT_MONTH })),
    });
  }

  // ---- the iCal feed -----------------------------------------------------------------------------------------------
  let feed = options.feedActive === true;
  let feedUrl: string | null = null;

  // ---- entries with links and files --------------------------------------------------------------------------------
  const links = new Map<string, EventLink[]>();
  const removedFiles = new Set<string>();
  let removalFails = false;
  let nextLink = 500;

  const attachmentId = (eventKey: string, index: number): string => (eventKey === "e100" ? guid(10, 10_000 + index) : guid(10, num(eventKey) * 100 + index));

  function timelineOf(matterKey: string) {
    const answer = timelineResponse(matterKey);
    return {
      ...answer,
      events: answer.events.map((event) => {
        const eventKey = EVENTS.find((e) => ids.event(e.id) === event.id)!.id;
        const row = EVENTS.find((e) => e.id === eventKey)!;
        return {
          ...event,
          links: links.get(eventKey) ?? [],
          attachments: row.files
            .map((fileName, index) => ({ fileName, index }))
            .filter(({ index }) => !removedFiles.has(attachmentId(eventKey, index)))
            .map(({ fileName, index }) =>
              AttachmentSchema.parse({
                id: attachmentId(eventKey, index),
                eventId: event.id,
                matterId: event.matterId,
                clientId: ids.client(matterOf(matterKey).client),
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

  const ranges: string[] = [];
  const api: OfficeApi = {
    ...base,
    setUser: (key) => {
      current = key;
      base.setUser(key);
    },
    invoices: () => sortedInvoices().map((i) => structuredClone(i)),
    feedUrl: () => feedUrl,
    feedActive: () => feed,
    get removalFails() {
      return removalFails;
    },
    set removalFails(value: boolean) {
      removalFails = value;
    },
    seedEntry: ({ links: withLinks = true, files: withFiles = true } = {}) => {
      EVENTS.push({ id: "e100", m: "m5", d: TODAY, from: "10:00", to: "10:30", by: "MT", kind: "Σημείωση", bill: true, note: ENTRY_NOTE, files: withFiles ? ["ektesi.pdf", "apofasi.pdf"] : [] });
      if (withLinks) links.set("e100", [{ id: guid(13, nextLink++), url: ENTRY_LINK, label: null, kind: inferLinkKind(ENTRY_LINK) }]);
      return { eventId: ids.event("e100"), matterId: ids.matter("m5") };
    },
    calendarRanges: () => ranges,
    quickLogged: () =>
      [...base.state.quick.entries()].map(([actionKey, minutes]) => ({
        matterCode: matterOf((ACTIONS.find((a) => a.id === actionKey) as DemoAction).m).code,
        occurredOn: TODAY,
        minutes,
      })),
  };

  // ---- handlers ----------------------------------------------------------------------------------------------------
  server.use(
    http.get(`${API}/calendar`, ({ request }) =>
      guard(() => {
        const query = new URL(request.url).searchParams;
        const parsed = CalendarQuery.safeParse({ from: query.get("from"), to: query.get("to") });
        if (!parsed.success) return problem(400, PROBLEM_CODES.validation);
        const { from, to } = parsed.data;
        ranges.push(`${from}..${to}`);
        const open = ACTIONS.filter((a) => !a.done && !base.state.completed.has(a.id) && matterOf(a.m).status === "active");
        const days: unknown[] = [];
        for (let date = from; date <= to; date = addDays(date, 1)) {
          const steps = open
            .filter((a) => a.due === date)
            .sort((a, b) => matterOf(a.m).code.localeCompare(matterOf(b.m).code))
            .map((a) => {
              const matter = matterOf(a.m);
              const client = clientOf(matter.client);
              return TodayActionSchema.parse({
                ...step(a),
                matterCode: matter.code,
                matterTitle: matter.title,
                clientId: ids.client(client.id),
                clientName: client.name,
                clientShortName: client.short,
                ownerName: personName(a.who),
                ownerInitials: personInitials(a.who),
                loggedTodayMinutes: base.state.quick.get(a.id) ?? 0,
                chainLength: chainLengthOf(a),
              });
            });
          const seeded = EVENTS.filter((e) => e.d === date && matterOf(e.m).status === "active").map(eventSummary);
          const quick: EventSummary[] =
            date === TODAY
              ? [...base.state.quick.entries()].map(([actionKey, minutes]) => {
                  const action = ACTIONS.find((a) => a.id === actionKey) as DemoAction;
                  return { ...eventSummary({ id: `e${900 + num(actionKey)}`, m: action.m, d: TODAY, by: current ?? "MT", kind: "Σημείωση", bill: true, note: action.t, files: [] }), minutes, source: "quick" as const, createdAt: NOW };
                })
              : [];
          days.push({ date, steps, events: [...seeded, ...quick] });
        }
        return HttpResponse.json(CalendarResponse.parse({ from, to, days }));
      }),
    ),

    http.get(`${API}/me/calendar-feed`, () =>
      guard(() => HttpResponse.json(CalendarFeedStatus.parse({ active: feed, createdAt: feed ? NOW : null, lastUsedAt: null }))),
    ),
    http.post(`${API}/me/calendar-feed`, async ({ request }) => {
      await note(request);
      return guard(() => {
        feed = true;
        feedUrl = FEED_URL;
        return HttpResponse.json(CalendarFeedCreated.parse({ url: FEED_URL, createdAt: NOW }), { status: 201 });
      });
    }),
    http.delete(`${API}/me/calendar-feed`, async ({ request }) => {
      await note(request);
      return guard(() => {
        feed = false;
        feedUrl = null;
        return new HttpResponse(null, { status: 204 });
      });
    }),

    http.get(`${API}/finance/statement`, () => guard(() => HttpResponse.json(statement()))),
    http.get(`${API}/invoices`, ({ request }) =>
      guard(() => {
        const clientId = new URL(request.url).searchParams.get("clientId");
        return HttpResponse.json(InvoiceListResponse.parse({ invoices: sortedInvoices().filter((i) => !clientId || i.clientId === clientId) }));
      }),
    ),
    http.post(`${API}/invoices`, async ({ request }) => {
      const body = await note(request);
      return guard(() => {
        const parsed = RecordInvoiceRequest.safeParse(body);
        if (!parsed.success) return problem(400, PROBLEM_CODES.validation);
        const client = CLIENTS.find((c) => ids.client(c.id) === parsed.data.clientId);
        if (!client) return problem(404, PROBLEM_CODES.notFound);
        if (invoiceRows.some((i) => i.externalNumber === parsed.data.externalNumber)) return problem(409, PROBLEM_CODES.invoiceDuplicateNumber);
        nextInvoice += 1;
        const gross = grossCents(parsed.data.netCents, parsed.data.vatRateBp);
        const created = InvoiceSchema.parse({
          id: guid(14, nextInvoice),
          clientId: parsed.data.clientId,
          clientName: client.name,
          clientShortName: client.short,
          externalNumber: parsed.data.externalNumber,
          issuedOn: parsed.data.issuedOn,
          netCents: parsed.data.netCents,
          vatRateBp: parsed.data.vatRateBp,
          grossCents: gross,
          paidCents: 0,
          status: "unpaid",
          note: parsed.data.note ?? null,
          payments: [],
          createdAt: NOW,
        });
        invoiceRows.push(created);
        return HttpResponse.json(created, { status: 201 });
      });
    }),
    http.post(`${API}/invoices/:invoiceId/payments`, async ({ params, request }) => {
      const body = await note(request);
      return guard(() => {
        const invoice = invoiceRows.find((i) => i.id === params.invoiceId);
        if (!invoice) return problem(404, PROBLEM_CODES.notFound);
        const parsed = RecordPaymentRequest.safeParse(body);
        if (!parsed.success) return problem(400, PROBLEM_CODES.validation);
        if (parsed.data.amountCents > invoice.grossCents - invoice.paidCents) return problem(400, PROBLEM_CODES.paymentExceedsBalance);
        nextPayment += 1;
        invoice.payments.push({ id: guid(16, nextPayment), invoiceId: invoice.id, receivedOn: parsed.data.receivedOn, amountCents: parsed.data.amountCents, createdAt: NOW });
        refresh(invoice);
        return HttpResponse.json(InvoiceSchema.parse(invoice));
      });
    }),

    http.get(`${API}/matters/:matterId/events`, ({ params }) =>
      guard(() => {
        const key = MATTERS.find((m) => ids.matter(m.id) === params.matterId)?.id;
        return key ? HttpResponse.json(timelineOf(key)) : problem(404, PROBLEM_CODES.notFound);
      }),
    ),
    http.patch(`${API}/events/:eventId`, async ({ params, request }) => {
      const raw = await note(request);
      return guard(() => {
        const row = EVENTS.find((e) => ids.event(e.id) === params.eventId);
        if (!row) return problem(404, PROBLEM_CODES.notFound);
        if (!isAdmin() && row.by !== current) return problem(403, PROBLEM_CODES.forbidden);
        const parsed = UpdateEventRequest.safeParse(raw);
        if (!parsed.success) return problem(400, PROBLEM_CODES.validation);
        const change = parsed.data;
        if (change.note !== undefined) row.note = change.note;
        if (change.occurredOn !== undefined) row.d = change.occurredOn;
        if (change.billable !== undefined) row.bill = change.billable;
        if (change.links !== undefined) {
          links.set(
            row.id,
            change.links.map((link) => {
              const url = typeof link === "string" ? link : link.url;
              nextLink += 1;
              return { id: guid(13, nextLink), url, label: typeof link === "string" ? null : (link.label ?? null), kind: inferLinkKind(url) };
            }),
          );
        }
        const event = timelineOf(row.m).events.find((e) => e.id === params.eventId);
        return HttpResponse.json(TimelineEventSchema.parse(event));
      });
    }),
    http.delete(`${API}/attachments/:attachmentId`, async ({ params, request }) => {
      await note(request);
      return guard(() => {
        if (removalFails) return problem(500, PROBLEM_CODES.internal);
        for (const row of EVENTS) {
          const index = row.files.findIndex((_, at) => attachmentId(row.id, at) === params.attachmentId);
          if (index >= 0 && !removedFiles.has(attachmentId(row.id, index))) {
            removedFiles.add(attachmentId(row.id, index));
            return new HttpResponse(null, { status: 204 });
          }
        }
        return problem(404, PROBLEM_CODES.notFound);
      });
    }),
  );

  return api;
}

