// Single source of the e2e environment: ports, origins, the pinned business clock, the seeded users. The Playwright config,
// the fixtures and the server start scripts all read it from here (the scripts through the environment the config passes).

/** Business clock of every e2e run (SPEC §2.5): the reference day of the seed and the prototype, 14 Dec 2026. */
export const FIXED_NOW = "2026-12-14T09:00:00+02:00";

/** The API origin the web build was compiled against (NEXT_PUBLIC_API_URL is inlined at build time). */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080").replace(/\/+$/, "");
export const API_PORT = Number(new URL(API_URL).port || 80);

export const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 3000);
export const WEB_URL = `http://localhost:${WEB_PORT}`;

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://app:app@127.0.0.1:55432/app_test";

/** Password of every seeded user in e2e runs (the seed takes it from SEED_USER_PASSWORD). Not a secret. */
export const SEED_PASSWORD = process.env.SEED_USER_PASSWORD || "e2e-fake-password-0001";
/** Session signing secret of the e2e API. Not a secret. */
export const AUTH_SECRET = "e2e-fake-auth-secret-not-a-secret-0123456789";

export interface E2eUser {
  email: string;
  admin: boolean;
}

/** The six seeded users (SPEC §9). `maria` is the administrator. */
export const USERS = {
  maria: { email: "maria@theodoridou-law.example", admin: true },
  nikos: { email: "n.papadakis@theodoridou-law.example", admin: false },
  eleni: { email: "e.savvidou@theodoridou-law.example", admin: false },
  anna: { email: "a.petridou@theodoridou-law.example", admin: false },
  thodoris: { email: "t.lazaridis@theodoridou-law.example", admin: false },
  katerina: { email: "k.bei@theodoridou-law.example", admin: false },
} as const satisfies Record<string, E2eUser>;

/** Roles by their everyday names, for tests that care about the permission and not the person. */
export const USER_ALIASES = {
  admin: "maria",
  lawyer: "nikos",
  trainee: "thodoris",
  secretary: "katerina",
} as const satisfies Record<string, keyof typeof USERS>;

export type UserKey = keyof typeof USERS | keyof typeof USER_ALIASES;

export function resolveUser(key: UserKey): E2eUser {
  const real = key in USER_ALIASES ? USER_ALIASES[key as keyof typeof USER_ALIASES] : (key as keyof typeof USERS);
  return USERS[real];
}
