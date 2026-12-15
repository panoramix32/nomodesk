// Shared plumbing of the wave 2 acceptance tests: worlds (the demo seed, or a small SQL office) with the callers named
// by the x-test-person header, request helpers, problem+json readers, and SQL fixtures for the rows a later route would
// leave (events, chains and their steps, attachments, clients, categories). Everything goes through the public HTTP
// surface or plain SQL on the worker schema; nothing here imports a module that does not exist yet.
import { randomUUID } from "node:crypto";
import type { LightMyRequestResponse } from "fastify";
import { normalizeGreek } from "@nomodesk/shared";
import type { Env } from "../../../src/config/env.js";
import { asPeople, createTestApp, TEST_PERSON_HEADER, truncateAll, type TestApp } from "../index.js";
import type { DestinationStream } from "pino";
import { sha256Hex } from "./files.js";
import type { MemoryStore } from "./store.js";
import { createMatterWorld, createOffice, NAMES, personByName, seedDemo, sql, type Office, type PersonRow } from "./office.js";

export { TEST_PERSON_HEADER };

export const TODAY = "2026-12-14";

export const SEEDED_NAMES = {
  ...NAMES,
  es: "Ελένη Σαββίδου",
  ap: "Άννα Πετρίδου",
  km: "Κατερίνα Μπέη",
} as const;

export interface AppOptions {
  config?: Partial<Env>;
  /** An object store double handed to the storage module (`app.injected.storage`). */
  storage?: MemoryStore;
  logStream?: DestinationStream;
}

type Callers = Record<string, PersonRow>;

export async function appFor(callers: Callers, options: AppOptions = {}): Promise<TestApp> {
  return createTestApp({
    sessionResolver: asPeople(callers),
    ...(options.config ? { config: options.config } : {}),
    ...(options.storage ? { storage: options.storage } : {}),
    ...(options.logStream ? { logStream: options.logStream } : {}),
  });
}

export interface SeededWorld {
  app: TestApp;
  practiceId: string;
  mt: PersonRow;
  np: PersonRow;
  tl: PersonRow;
  es: PersonRow;
  km: PersonRow;
}

/** The demo seed on the reference day with callers `mt`, `np`, `tl`, `es` and `km` (by header). */
export async function seededWorld(options: AppOptions = {}): Promise<SeededWorld> {
  await truncateAll();
  await seedDemo();
  const mt = await personByName(SEEDED_NAMES.mt);
  const np = await personByName(SEEDED_NAMES.np);
  const tl = await personByName(SEEDED_NAMES.tl);
  const es = await personByName(SEEDED_NAMES.es);
  const km = await personByName(SEEDED_NAMES.km);
  const app = await appFor({ mt, np, tl, es, km }, options);
  return { app, practiceId: mt.practiceId, mt, np, tl, es, km };
}

export interface OfficeWorld {
  app: TestApp;
  office: Office;
  /** A second, unrelated practice with its own people; its callers are `otherMt`. */
  other: Office;
  mt: PersonRow;
  np: PersonRow;
  tl: PersonRow;
}

/** A small SQL office (MT admin, NP, TL) and a second practice; callers `mt`, `np`, `tl` and `otherMt`. */
export async function officeWorld(options: AppOptions = {}): Promise<OfficeWorld> {
  await truncateAll();
  const office = await createOffice({ logins: false });
  const other = await createOffice({ logins: false });
  const app = await appFor({ mt: office.mt, np: office.np, tl: office.tl, otherMt: other.mt }, options);
  return { app, office, other, mt: office.mt, np: office.np, tl: office.tl };
}

// --- Requests ---------------------------------------------------------------------------------------------------------

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** One request as the named caller (null = no session), JSON payload when given. */
export function call(
  app: TestApp,
  who: string | null,
  method: Method,
  url: string,
  payload?: unknown,
  extra: { headers?: Record<string, string>; remoteAddress?: string } = {},
): Promise<LightMyRequestResponse> {
  return app.inject({
    method,
    url,
    headers: { ...(who ? { [TEST_PERSON_HEADER]: who } : {}), ...extra.headers },
    ...(payload === undefined ? {} : { payload: payload as object }),
    ...(extra.remoteAddress ? { remoteAddress: extra.remoteAddress } : {}),
  });
}

/** A multipart upload (see `multipartUpload`) as the named caller. */
export function postMultipart(
  app: TestApp,
  who: string | null,
  url: string,
  body: { payload: Buffer; headers: Record<string, string> },
): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "POST",
    url,
    headers: { ...(who ? { [TEST_PERSON_HEADER]: who } : {}), ...body.headers },
    payload: body.payload,
  });
}

export function body<T = Record<string, unknown>>(res: Pick<LightMyRequestResponse, "body">): T {
  return JSON.parse(res.body) as T;
}

export interface ProblemBody {
  code?: string;
  status?: number;
  requestId?: string;
  errors?: Array<{ path: string; code: string }>;
}

/** The problem+json fields of an answer, or an empty object when the body is not JSON. */
export function problemOf(res: Pick<LightMyRequestResponse, "body">): ProblemBody {
  try {
    return JSON.parse(res.body) as ProblemBody;
  } catch {
    return {};
  }
}

export function errorPaths(res: Pick<LightMyRequestResponse, "body">): string[] {
  return (problemOf(res).errors ?? []).map((e) => e.path);
}

/** True for the answers that mean "refused": a client error that is neither an auth failure nor a missing route. */
export function isRefusal(res: Pick<LightMyRequestResponse, "statusCode" | "body">): boolean {
  return [400, 409, 422].includes(res.statusCode) && typeof problemOf(res).code === "string";
}

/** The ids of a list answer, in order. */
export function idsOf(rows: ReadonlyArray<{ id: string }>): string[] {
  return rows.map((row) => row.id);
}

// --- SQL fixtures -----------------------------------------------------------------------------------------------------

export async function idOf(table: string, where: string, params: unknown[] = []): Promise<string> {
  const rows = await sql<{ id: string }>(`select id from ${table} where ${where}`, params);
  if (rows.length !== 1) throw new Error(`expected exactly one ${table} row where ${where}, found ${rows.length}`);
  return (rows[0] as { id: string }).id;
}

export const clientIdByShortName = (shortName: string) => idOf("clients", "short_name = $1", [shortName]);
export const categoryIdByName = (name: string) => idOf("categories", "name = $1", [name]);
export const templateIdByName = (name: string) => idOf("templates", "name = $1", [name]);
export const stepIdByTitle = (title: string) => idOf("actions", "title = $1", [title]);

export async function insertClientNamed(
  practiceId: string,
  createdBy: string,
  name: string,
  shortName: string | null = null,
): Promise<string> {
  const rows = await sql<{ id: string }>(
    `insert into clients (practice_id, name, short_name, type, name_search, created_by)
     values ($1, $2, $3, 'legal', $4, $5) returning id`,
    [practiceId, name, shortName, normalizeGreek(name), createdBy],
  );
  return (rows[0] as { id: string }).id;
}

export async function insertCategoryRow(practiceId: string, name: string, groupName: string, sortOrder: number): Promise<string> {
  const rows = await sql<{ id: string }>(
    `insert into categories (practice_id, name, group_name, sort_order) values ($1, $2, $3, $4) returning id`,
    [practiceId, name, groupName, sortOrder],
  );
  return (rows[0] as { id: string }).id;
}

export interface EventRowSpec {
  matterId: string;
  authorId: string;
  createdBy?: string;
  occurredOn?: string;
  startTime?: string | null;
  endTime?: string | null;
  minutes?: number;
  kind?: string;
  note?: string;
  billable?: boolean;
  rateCents?: number;
  source?: "composer" | "quick";
  sourceActionId?: string | null;
}

export async function insertEventRow(practiceId: string, spec: EventRowSpec): Promise<string> {
  const rows = await sql<{ id: string }>(
    `insert into events (practice_id, matter_id, occurred_on, start_time, end_time, minutes, kind, note, author_person_id, billable, rate_cents, source, source_action_id, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning id`,
    [
      practiceId, spec.matterId, spec.occurredOn ?? TODAY, spec.startTime ?? null, spec.endTime ?? null, spec.minutes ?? 0,
      spec.kind ?? "note", spec.note ?? "Σημείωση δοκιμής", spec.authorId, spec.billable ?? true, spec.rateCents ?? 0,
      spec.source ?? "composer", spec.sourceActionId ?? null, spec.createdBy ?? spec.authorId,
    ],
  );
  return (rows[0] as { id: string }).id;
}

export async function insertChain(practiceId: string, matterId: string, spec: { name?: string; version?: number } = {}): Promise<string> {
  const rows = await sql<{ id: string }>(
    `insert into chains (practice_id, matter_id, name, version) values ($1, $2, $3, $4) returning id`,
    [practiceId, matterId, spec.name ?? "Αλυσίδα δοκιμής", spec.version ?? 1],
  );
  return (rows[0] as { id: string }).id;
}

export interface ChainStepSpec {
  matterId: string;
  chainId: string;
  position: number;
  ownerPersonId: string;
  title: string;
  dueOn: string | null;
  status?: "open" | "done";
  dueSource?: "template" | "manual";
  isDeadline?: boolean;
  doneBy?: string | null;
}

export async function insertChainStep(practiceId: string, spec: ChainStepSpec): Promise<string> {
  const status = spec.status ?? "open";
  const rows = await sql<{ id: string }>(
    `insert into actions (practice_id, matter_id, chain_id, position, title, owner_person_id, due_on, is_deadline, due_source, status, done_at, done_by, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $6) returning id`,
    [
      practiceId, spec.matterId, spec.chainId, spec.position, spec.title, spec.ownerPersonId, spec.dueOn, spec.isDeadline ?? false,
      spec.dueSource ?? "template", status, status === "done" ? new Date(Date.now() - 3_600_000) : null,
      status === "done" ? (spec.doneBy ?? spec.ownerPersonId) : null,
    ],
  );
  return (rows[0] as { id: string }).id;
}

export interface AttachmentSpec {
  practiceId: string;
  eventId: string;
  matterId: string;
  clientId: string;
  uploadedBy: string;
  fileName?: string;
  mimeType?: string;
  /** The stored bytes; with `store` the object is put there under the row's key. */
  bytes?: Buffer;
  /** Size for a row without bytes (quota and count fixtures). */
  sizeBytes?: number;
  store?: MemoryStore;
}

/** An attachment row (and, with bytes and a store, its object) under the key layout of the spec: p/<practice>/c/<client>/m/<matter>/<id>. */
export async function insertAttachmentRow(spec: AttachmentSpec): Promise<{ id: string; key: string; sha256: string }> {
  const id = randomUUID();
  const key = `p/${spec.practiceId}/c/${spec.clientId}/m/${spec.matterId}/${id}`;
  const fileName = spec.fileName ?? "αρχείο-δοκιμής.pdf";
  const size = spec.bytes?.length ?? spec.sizeBytes ?? 0;
  const sha256 = spec.bytes ? sha256Hex(spec.bytes) : sha256Hex(Buffer.from(`${id}:${fileName}`, "utf8"));
  await sql(
    `insert into attachments (id, practice_id, event_id, matter_id, client_id, file_name, mime_type, size_bytes, sha256, storage_key, uploaded_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [id, spec.practiceId, spec.eventId, spec.matterId, spec.clientId, fileName, spec.mimeType ?? "application/pdf", size, sha256, key, spec.uploadedBy],
  );
  if (spec.bytes && spec.store) await spec.store.put(key, spec.bytes, spec.mimeType ?? "application/pdf");
  return { id, key, sha256 };
}

/** One practice's world for the upload tests: MT's matter with one event, ready for attachments. */
export async function eventWorld(office: Office, code = "Φ-2026/001") {
  const world = await createMatterWorld(office, code);
  const eventId = await insertEventRow(office.practiceId, { matterId: world.matterId, authorId: office.mt.id });
  return { ...world, eventId };
}

/** The rows of a matter's steps in a stable order, for "nothing changed" comparisons. */
export async function stepSnapshot(matterId: string): Promise<unknown[]> {
  return sql(
    `select id, chain_id, position, title, owner_person_id, due_on::text as due_on, is_deadline, due_source, status, done_by
       from actions where matter_id = $1 order by id`,
    [matterId],
  );
}
