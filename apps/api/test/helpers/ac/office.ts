// Fixtures of the wave 1 acceptance tests, written with SQL on the worker schema (the same way the real routes of a
// later wave would leave the data): a practice with the three people the criteria name (MT, NP, TL), clients, matters
// and steps, aged sessions, and the demo seed through its entry point. The seed is loaded dynamically so that a
// missing entry point is an assertion about missing behaviour, not a load error.
import { expect } from "vitest";
import type { SetCookie } from "./http.js";
import { createDb } from "../../../src/db/client.js";
import { adminPool, testSchema } from "../../setup/pg.js";

export const WEB_URL = "http://localhost:3000";

/** The password every fixture user starts with (the hash below is its Argon2id encoding, memory 19 MiB, 2 passes). */
export const INITIAL_PASSWORD = "initial-password-test-value";
// Precomputed with the reference Argon2 library; a test fixture, not a secret. Standard PHC string, so any Argon2id
// verifier reads the parameters from it.
export const INITIAL_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$o/HC1OW2BxgpOktcbX6PkA$+KRX5tTIe9aM2cy1vA9A38MeUsrPPkdgZgvoNeaUSHM";

export const SEED_PASSWORD = "seed-password-test-value";
export const REFERENCE_DAY = "2026-12-14";
export const REFERENCE_NOW = "2026-12-14T09:00:00+02:00";

export const NAMES = {
  mt: "Μαρία Θεοδωρίδου",
  np: "Νίκος Παπαδάκης",
  tl: "Θοδωρής Λαζαρίδης",
} as const;

export interface PersonRow {
  id: string;
  practiceId: string;
  authUserId: string | null;
  email: string;
  fullName: string;
  isAdmin: boolean;
  defaultRateCents: number;
}

export interface Office {
  practiceId: string;
  mt: PersonRow;
  np: PersonRow;
  tl: PersonRow;
}

const pool = () => adminPool();

export async function sql<T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const { rows } = await pool().query(text, params);
  return rows as T[];
}

export async function count(table: string, where = "true", params: unknown[] = []): Promise<number> {
  const rows = await sql<{ n: string }>(`select count(*)::text as n from ${table} where ${where}`, params);
  return Number(rows[0]?.n ?? 0);
}

async function insertPerson(
  practiceId: string,
  spec: { fullName: string; initials: string; email: string; rate: number; admin: boolean; login: boolean },
): Promise<PersonRow> {
  let authUserId: string | null = null;
  if (spec.login) {
    authUserId = `auth-${spec.initials}-${spec.email}`;
    await sql(`insert into auth_user (id, name, email, email_verified) values ($1, $2, $3, true)`, [
      authUserId,
      spec.fullName,
      spec.email,
    ]);
    await sql(
      `insert into auth_account (id, account_id, provider_id, user_id, password) values ($1, $2, 'credential', $2, $3)`,
      [`account-${authUserId}`, authUserId, INITIAL_PASSWORD_HASH],
    );
  }
  const rows = await sql<{ id: string }>(
    `insert into people (practice_id, kind, full_name, initials, role_title, office, email, default_rate_cents, is_admin, active, auth_user_id)
     values ($1, 'user', $2, $3, $4, 'Κέντρο', $5, $6, $7, true, $8) returning id`,
    [practiceId, spec.fullName, spec.initials, spec.admin ? "Εταίρος" : "Δικηγόρος", spec.email, spec.rate, spec.admin, authUserId],
  );
  return {
    id: (rows[0] as { id: string }).id,
    practiceId,
    authUserId,
    email: spec.email,
    fullName: spec.fullName,
    isAdmin: spec.admin,
    defaultRateCents: spec.rate,
  };
}

/** One practice with MT (admin, 150 € per hour), NP (110 €) and TL (110 €); users can sign in with INITIAL_PASSWORD. */
export async function createOffice(options: { logins?: boolean } = {}): Promise<Office> {
  const login = options.logins ?? true;
  const practice = await sql<{ id: string }>(
    `insert into practices (name) values ('Θεοδωρίδου & Συνεργάτες') returning id`,
  );
  const practiceId = (practice[0] as { id: string }).id;
  const mt = await insertPerson(practiceId, {
    fullName: NAMES.mt, initials: "ΜΘ", email: "maria@office.example.test", rate: 15000, admin: true, login,
  });
  const np = await insertPerson(practiceId, {
    fullName: NAMES.np, initials: "ΝΠ", email: "nikos@office.example.test", rate: 11000, admin: false, login,
  });
  const tl = await insertPerson(practiceId, {
    fullName: NAMES.tl, initials: "ΘΛ", email: "thodoris@office.example.test", rate: 11000, admin: false, login,
  });
  return { practiceId, mt, np, tl };
}

export async function insertClient(
  practiceId: string,
  createdBy: string,
  spec: { name: string; shortName?: string; email?: string; phone?: string; taxId?: string },
): Promise<string> {
  const rows = await sql<{ id: string }>(
    `insert into clients (practice_id, name, short_name, type, tax_id, phone, email, name_search, created_by)
     values ($1, $2, $3, 'legal', $4, $5, $6, lower($2), $7) returning id`,
    [practiceId, spec.name, spec.shortName ?? null, spec.taxId ?? null, spec.phone ?? null, spec.email ?? null, createdBy],
  );
  return (rows[0] as { id: string }).id;
}

export async function insertCategory(practiceId: string, name = "Ενοχικό"): Promise<string> {
  const rows = await sql<{ id: string }>(
    `insert into categories (practice_id, name, group_name, sort_order) values ($1, $2, 'Αστικό', 1) returning id`,
    [practiceId, name],
  );
  return (rows[0] as { id: string }).id;
}

export async function insertMatter(
  practiceId: string,
  spec: {
    clientId: string;
    categoryId: string;
    leadPersonId: string;
    code: string;
    title: string;
    status?: "active" | "archived";
    openedOn?: string;
    closedOn?: string | null;
    rateCents?: number | null;
  },
): Promise<string> {
  const match = /(\d{4})\/(\d+)$/.exec(spec.code);
  const rows = await sql<{ id: string }>(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, rate_cents, opened_on, closed_on, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, lower($7), $8, $9, $10, $11, $12, $9) returning id`,
    [
      practiceId, spec.clientId, spec.code, Number(match?.[1] ?? 2026), Number(match?.[2] ?? 1), spec.categoryId,
      spec.title, spec.status ?? "active", spec.leadPersonId, spec.rateCents ?? null, spec.openedOn ?? "2026-10-01",
      spec.closedOn ?? null,
    ],
  );
  return (rows[0] as { id: string }).id;
}

export async function insertStep(
  practiceId: string,
  spec: {
    matterId: string;
    ownerPersonId: string;
    title: string;
    dueOn: string | null;
    status?: "open" | "done";
    doneBy?: string | null;
  },
): Promise<string> {
  const status = spec.status ?? "open";
  const rows = await sql<{ id: string }>(
    `insert into actions (practice_id, matter_id, title, owner_person_id, due_on, status, done_at, done_by, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $4) returning id`,
    [
      practiceId, spec.matterId, spec.title, spec.ownerPersonId, spec.dueOn, status,
      status === "done" ? new Date(Date.now() - 3_600_000) : null, status === "done" ? (spec.doneBy ?? spec.ownerPersonId) : null,
    ],
  );
  return (rows[0] as { id: string }).id;
}

/** A practice, a client and an active matter led by MT: the smallest world a step or an event can live in. */
export async function createMatterWorld(
  office: Office,
  code = "Φ-2026/001",
  names: { clientName?: string; clientShortName?: string; title?: string } = {},
) {
  const clientId = await insertClient(office.practiceId, office.mt.id, {
    name: names.clientName ?? "Δοκιμαστικός Πελάτης ΑΕ",
    shortName: names.clientShortName ?? "ΔΟΚΙΜΗ",
  });
  const categoryId = await insertCategory(office.practiceId);
  const matterId = await insertMatter(office.practiceId, {
    clientId, categoryId, leadPersonId: office.mt.id, code, title: names.title ?? "Δοκιμαστικός φάκελος",
  });
  return { clientId, categoryId, matterId };
}

// --- Sessions -----------------------------------------------------------------------------------------------------

/**
 * Rewrites the times of the session behind a cookie, on the real clock: `createdAgoMs` and `lastUsedAgoMs` are
 * relative to the current time, and the idle expiry is last use + 12 hours (SPEC §6).
 */
export async function ageSession(cookie: SetCookie, createdAgoMs: number, lastUsedAgoMs: number): Promise<string> {
  const value = decodeURIComponent(cookie.value);
  const now = Date.now();
  const lastUsed = new Date(now - lastUsedAgoMs);
  const rows = await sql<{ id: string }>(
    `update auth_session set created_at = $2, updated_at = $3, expires_at = $4 where starts_with($1, token) returning id`,
    [value, new Date(now - createdAgoMs), lastUsed, new Date(lastUsed.getTime() + 12 * 3_600_000)],
  );
  expect(rows, "the cookie belongs to exactly one stored session").toHaveLength(1);
  return (rows[0] as { id: string }).id;
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

// --- The demo seed (T-10), loaded through its entry point ---------------------------------------------------------

type RunSeed = (
  db: unknown,
  options: { today: string; password: string; reset: boolean; demoMode: boolean },
) => Promise<unknown>;

async function loadSeedEntry(): Promise<RunSeed | null> {
  try {
    const mod = (await import("../../../src/seed/index.js")) as { runSeed?: unknown };
    return typeof mod.runSeed === "function" ? (mod.runSeed as RunSeed) : null;
  } catch {
    return null;
  }
}

/** Seeds the empty worker schema through `runSeed` (apps/api/src/seed/index.ts), as the day `today`. */
export async function seedDemo(options: { today?: string; password?: string } = {}): Promise<void> {
  const runSeed = await loadSeedEntry();
  expect(runSeed, "the seed entry point runSeed is exported by apps/api/src/seed/index.ts").not.toBeNull();
  const { db, pool: seedPool } = createDb({ DATABASE_URL: process.env.DATABASE_URL });
  try {
    await (runSeed as RunSeed)(db, {
      today: options.today ?? REFERENCE_DAY,
      password: options.password ?? SEED_PASSWORD,
      reset: false,
      demoMode: true,
    });
  } finally {
    await seedPool.end();
  }
}

export async function personByName(fullName: string): Promise<PersonRow> {
  const rows = await sql<{
    id: string; practice_id: string; auth_user_id: string | null; email: string | null; full_name: string;
    is_admin: boolean; default_rate_cents: number;
  }>(`select id, practice_id, auth_user_id, email, full_name, is_admin, default_rate_cents from people where full_name = $1`, [fullName]);
  expect(rows, `the seed holds the person ${fullName}`).toHaveLength(1);
  const row = rows[0] as NonNullable<(typeof rows)[number]>;
  return {
    id: row.id, practiceId: row.practice_id, authUserId: row.auth_user_id, email: row.email ?? "",
    fullName: row.full_name, isAdmin: row.is_admin, defaultRateCents: row.default_rate_cents,
  };
}

export async function matterByCode(code: string): Promise<{ id: string; clientId: string; title: string }> {
  const rows = await sql<{ id: string; client_id: string; title: string }>(
    `select id, client_id, title from matters where code = $1`, [code],
  );
  expect(rows, `the seed holds the matter ${code}`).toHaveLength(1);
  const row = rows[0] as NonNullable<(typeof rows)[number]>;
  return { id: row.id, clientId: row.client_id, title: row.title };
}

/** The ΒΟΡΤΥΠ client (short name) of the seed, with the contact fields a response must not leak. */
export async function vortypClient(): Promise<{
  id: string; name: string; contactName: string | null; phone: string | null; email: string | null; taxId: string | null;
}> {
  const rows = await sql<{
    id: string; name: string; contact_name: string | null; phone: string | null; email: string | null; tax_id: string | null;
  }>(`select id, name, contact_name, phone, email, tax_id from clients where short_name = 'ΒΟΡΤΥΠ' or name = 'ΒΟΡΤΥΠ'`);
  expect(rows, "the seed holds the client ΒΟΡΤΥΠ").toHaveLength(1);
  const row = rows[0] as NonNullable<(typeof rows)[number]>;
  return { id: row.id, name: row.name, contactName: row.contact_name, phone: row.phone, email: row.email, taxId: row.tax_id };
}

export function schemaName(): string {
  return testSchema();
}
