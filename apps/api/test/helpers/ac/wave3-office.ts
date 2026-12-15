// Shared plumbing of the wave 3 office tests (calendar, finance, iCal, administration, permissions, audit): SQL fixtures
// for invoices, payments and templates, table digests for "nothing changed" checks, a signed-in world with real
// sessions (Better Auth) for the flows that sign in, an iCalendar reader, and the route table of SPEC section 5 for the
// table-driven permission checks. Everything goes through the public HTTP surface or plain SQL on the worker schema;
// nothing here imports a module that does not exist yet.
import { createHash } from "node:crypto";
import type { LightMyRequestResponse } from "fastify";
import { expect } from "vitest";
import { createTestApp, truncateAll, type TestApp } from "../index.js";
import type { Mailer } from "../../../src/modules/mail/mailer.js";
import { signIn, WEB_ORIGIN, withCookie, type Signed } from "./http.js";
import type { CapturedMail } from "./smtp-sink.js";
import { createOffice, INITIAL_PASSWORD, sql, type Office } from "./office.js";
import type { Method } from "./wave2.js";
import { dataTables, testSchema } from "../../setup/pg.js";

export const WEB_URL = "https://web.example.test";
export const API_URL = "https://api.example.test";

export const sha256Text = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

// --- Digests ----------------------------------------------------------------------------------------------------------

/** An md5 of every row of each table (all data tables when none is named), for "no data has changed" comparisons. */
export async function digestTables(tables?: string[]): Promise<Record<string, string>> {
  const names = tables ?? (await dataTables(testSchema()));
  const digests: Record<string, string> = {};
  for (const table of names) {
    const rows = await sql<{ digest: string }>(
      `select coalesce(md5(string_agg(t::text, '|' order by t::text)), 'empty') as digest from "${table}" t`,
    );
    digests[table] = rows[0]?.digest ?? "empty";
  }
  return digests;
}

// --- SQL fixtures -----------------------------------------------------------------------------------------------------

export async function insertInvoice(
  practiceId: string,
  spec: { clientId: string; createdBy: string; number: string; issuedOn: string; netCents: number; vatRateBp?: number },
): Promise<string> {
  const bp = spec.vatRateBp ?? 2400;
  const gross = spec.netCents + Math.round((spec.netCents * bp) / 10_000);
  const rows = await sql<{ id: string }>(
    `insert into invoices (practice_id, client_id, external_number, issued_on, net_cents, vat_rate_bp, gross_cents, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [practiceId, spec.clientId, spec.number, spec.issuedOn, spec.netCents, bp, gross, spec.createdBy],
  );
  return (rows[0] as { id: string }).id;
}

export async function insertPayment(
  practiceId: string,
  spec: { invoiceId: string; createdBy: string; receivedOn: string; amountCents: number },
): Promise<string> {
  const rows = await sql<{ id: string }>(
    `insert into payments (practice_id, invoice_id, received_on, amount_cents, created_by) values ($1, $2, $3, $4, $5) returning id`,
    [practiceId, spec.invoiceId, spec.receivedOn, spec.amountCents, spec.createdBy],
  );
  return (rows[0] as { id: string }).id;
}

export interface TemplateStepFixture {
  title: string;
  anchorLabel?: string | null;
  offsetValue?: number;
  offsetUnit?: "days" | "months";
  isDeadline?: boolean;
}

/** A template with its named dates and steps (lead-owned), as the route of a later wave would have left it. */
export async function insertTemplateRow(
  practiceId: string,
  spec: {
    categoryId: string;
    name: string;
    anchors?: string[];
    steps: TemplateStepFixture[];
    reviewedBy?: string | null;
  },
): Promise<string> {
  const reviewed = spec.reviewedBy ?? null;
  const template = await sql<{ id: string }>(
    `insert into templates (practice_id, category_id, name, reviewed_at, reviewed_by)
     values ($1, $2, $3, $4, $5) returning id`,
    [practiceId, spec.categoryId, spec.name, reviewed ? new Date() : null, reviewed],
  );
  const templateId = (template[0] as { id: string }).id;
  const anchorIds = new Map<string, string>();
  for (const [i, label] of (spec.anchors ?? []).entries()) {
    const rows = await sql<{ id: string }>(
      `insert into template_anchors (practice_id, template_id, label, sort_order) values ($1, $2, $3, $4) returning id`,
      [practiceId, templateId, label, i],
    );
    anchorIds.set(label, (rows[0] as { id: string }).id);
  }
  for (const [i, step] of spec.steps.entries()) {
    await sql(
      `insert into template_steps (practice_id, template_id, position, title, anchor_id, offset_value, offset_unit, owner_mode, is_deadline)
       values ($1, $2, $3, $4, $5, $6, $7, 'lead', $8)`,
      [
        practiceId, templateId, i + 1, step.title, step.anchorLabel ? (anchorIds.get(step.anchorLabel) ?? null) : null,
        step.offsetValue ?? 3, step.offsetUnit ?? "days", step.isDeadline ?? false,
      ],
    );
  }
  return templateId;
}

// --- A signed-in world: real sessions ---------------------------------------------------------------------------------

export type Who = "mt" | "np" | "tl";

export interface AuthWorld {
  app: TestApp;
  office: Office;
  signed: Record<Who, Signed>;
  /** A request with the session cookie of `who` (null: no session). */
  api(who: Who | null, method: Method, url: string, payload?: unknown): Promise<LightMyRequestResponse>;
}

/**
 * A small office (MT admin, NP, TL) whose three users have signed in through Better Auth. The app trusts the web origin,
 * so state-changing requests carry the Origin of a browser.
 */
export async function authWorld(
  options: { config?: Record<string, unknown>; mailer?: Pick<Mailer, "send" | "enabled"> } = {},
): Promise<AuthWorld> {
  await truncateAll();
  const office = await createOffice({ logins: true });
  const app = await createTestApp({
    config: { CORS_ORIGINS: [WEB_ORIGIN], PUBLIC_WEB_URL: WEB_URL, PUBLIC_API_URL: API_URL, ...options.config } as never,
    ...(options.mailer ? { mailer: options.mailer } : {}),
  });
  const signed = {} as Record<Who, Signed>;
  for (const who of ["mt", "np", "tl"] as const) {
    signed[who] = await signIn(app, office[who].email, INITIAL_PASSWORD);
    expect(signed[who].res.statusCode, `${who} signs in`).toBe(200);
  }
  return {
    app,
    office,
    signed,
    api: (who, method, url, payload) =>
      who === null
        ? app.inject({ method, url, ...(payload === undefined ? {} : { payload: payload as object }) })
        : withCookie(app, signed[who].header, method, url, payload),
  };
}

/** The token of an invitation or reset mail: the `token` of the link to the web app, or its last path segment. */
export function tokenOfMail(mail: CapturedMail): string {
  const link = mail.urls.find((u) => u.startsWith(WEB_URL));
  expect(link, "the mail carries a link to the web app").toBeDefined();
  const url = new URL(link as string);
  return url.searchParams.get("token") ?? decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "");
}

// --- iCalendar --------------------------------------------------------------------------------------------------------

export interface IcsProperty {
  name: string;
  params: string;
  value: string;
}

export interface IcsEventView {
  props: IcsProperty[];
  /** The value of the first property of that name (text unescaped), or undefined. */
  get(name: string): string | undefined;
  /** The raw parameter string of the first property of that name (`VALUE=DATE`), or undefined. */
  params(name: string): string | undefined;
}

/** RFC 5545 section 3.1: a line that starts with a space or a tab continues the previous one. */
export const unfoldIcs = (text: string): string => text.replace(/\r?\n[ \t]/g, "");

const unescapeIcsText = (value: string): string =>
  value.replace(/\\([nN,;\\])/g, (_m, ch: string) => (ch === "n" || ch === "N" ? "\n" : ch));

/** The VEVENT components of a calendar, with their properties. */
export function parseIcsEvents(text: string): IcsEventView[] {
  const events: IcsEventView[] = [];
  let current: IcsProperty[] | null = null;
  for (const line of unfoldIcs(text).split(/\r?\n/)) {
    if (line === "BEGIN:VEVENT") current = [];
    else if (line === "END:VEVENT") {
      if (current) {
        const props = current;
        events.push({
          props,
          get: (name) => {
            const prop = props.find((p) => p.name === name);
            return prop ? unescapeIcsText(prop.value) : undefined;
          },
          params: (name) => props.find((p) => p.name === name)?.params,
        });
      }
      current = null;
    } else if (current && line !== "") {
      const colon = line.indexOf(":");
      const head = colon === -1 ? line : line.slice(0, colon);
      const semi = head.indexOf(";");
      current.push({
        name: (semi === -1 ? head : head.slice(0, semi)).toUpperCase(),
        params: semi === -1 ? "" : head.slice(semi + 1),
        value: colon === -1 ? "" : line.slice(colon + 1),
      });
    }
  }
  return events;
}

/** Physical lines longer than 75 octets (the CRLF excluded): the folding rule of RFC 5545 section 3.1. */
export function overlongIcsLines(text: string): string[] {
  return text.split(/\r?\n/).filter((line) => Buffer.byteLength(line, "utf8") > 75);
}

/** The path and query of a feed URL (`https://host/ical/<token>/nomodesk.ics` -> `/ical/<token>/nomodesk.ics`). */
export const pathOfUrl = (url: string): string => {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
};

export const tokenOfFeedUrl = (url: string): string => {
  const match = /\/ical\/([^/]+)\/nomodesk\.ics$/.exec(new URL(url).pathname);
  return match?.[1] ?? "";
};

/** Sentences of at least 12 characters of a free text, as a leak check looks for them. */
export function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?;·])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);
}

// --- The route table of SPEC section 5 (every route that is not public) -------------------------------------------------

export interface RouteRow {
  method: Method;
  path: string;
  level: "user" | "admin";
}

const user = (method: Method, path: string): RouteRow => ({ method, path, level: "user" });
const admin = (method: Method, path: string): RouteRow => ({ method, path, level: "admin" });

/** SPEC section 5, in table order, without the public routes (health, config, the six /auth paths, the iCal feed). */
export const SPEC_ROUTES: readonly RouteRow[] = [
  user("GET", "/business-date"),
  user("GET", "/me"),
  user("POST", "/me/ready-seen"),
  user("GET", "/me/export"),
  user("GET", "/me/calendar-feed"),
  user("POST", "/me/calendar-feed"),
  user("DELETE", "/me/calendar-feed"),
  user("GET", "/practice/summary"),
  user("GET", "/people"),
  user("GET", "/categories"),
  user("GET", "/templates"),
  user("GET", "/register"),
  user("GET", "/clients"),
  user("GET", "/clients/duplicates"),
  user("GET", "/clients/:clientId"),
  user("POST", "/clients"),
  user("PATCH", "/clients/:clientId"),
  admin("GET", "/clients/:clientId/export"),
  admin("DELETE", "/clients/:clientId"),
  user("GET", "/matters/next-code"),
  user("POST", "/matters"),
  user("GET", "/matters/:matterId"),
  user("PATCH", "/matters/:matterId"),
  user("POST", "/matters/:matterId/archive"),
  user("POST", "/matters/:matterId/reopen"),
  user("PUT", "/matters/:matterId/anchor-dates"),
  user("PUT", "/matters/:matterId/chains/:chainId/steps"),
  user("GET", "/matters/:matterId/events"),
  user("POST", "/matters/:matterId/events"),
  user("PATCH", "/events/:eventId"),
  user("DELETE", "/events/:eventId"),
  user("POST", "/events/:eventId/attachments"),
  user("GET", "/attachments/:attachmentId/download"),
  user("DELETE", "/attachments/:attachmentId"),
  user("GET", "/today"),
  user("POST", "/matters/:matterId/actions"),
  user("PATCH", "/actions/:actionId"),
  user("DELETE", "/actions/:actionId"),
  user("POST", "/actions/:actionId/complete"),
  user("POST", "/actions/:actionId/reopen"),
  user("POST", "/actions/:actionId/quick-time"),
  user("GET", "/lookup"),
  user("GET", "/calendar"),
  user("GET", "/finance/statement"),
  user("GET", "/invoices"),
  user("POST", "/invoices"),
  admin("DELETE", "/invoices/:invoiceId"),
  user("POST", "/invoices/:invoiceId/payments"),
  admin("DELETE", "/payments/:paymentId"),
  admin("POST", "/categories"),
  admin("PATCH", "/categories/:categoryId"),
  admin("POST", "/templates"),
  admin("PUT", "/templates/:templateId"),
  admin("POST", "/templates/:templateId/review"),
  admin("DELETE", "/templates/:templateId"),
  admin("GET", "/users"),
  admin("POST", "/users"),
  admin("PATCH", "/users/:personId"),
  admin("POST", "/users/:personId/resend-invite"),
  admin("DELETE", "/users/:personId"),
  admin("POST", "/externals"),
  admin("PATCH", "/externals/:personId"),
  admin("GET", "/audit"),
];

/** A well-formed placeholder for every `:param` of a path (a valid-looking id that names nothing). */
export const withPlaceholders = (path: string): string => path.replace(/:[A-Za-z]+/g, "00000000-0000-4000-8000-000000000001");

export const routeLabel = (row: Pick<RouteRow, "method" | "path">): string => `${row.method} ${row.path}`;
