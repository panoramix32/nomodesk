// The API's configuration (SPEC §17, §11.1): every environment variable parsed by zod at boot. An empty or blank value
// counts as unset (.env files write `KEY=` for "not set"). Production refuses to start with a missing variable, a weak
// or placeholder AUTH_SECRET, PGPASSWORD or S3_SECRET_ACCESS_KEY, FIXED_NOW set or STORAGE_DRIVER=fs; every refusal
// names the variable and never echoes a secret. STORAGE_DRIVER defaults to s3 when S3_ENDPOINT is set (SPEC §8,
// ADR-30). SMTP_URL gets explicit timeouts (SMTP_TIMEOUTS_MS) unless it names them.
// `loadConfig` is the only entry point: buildApp() calls it, server.ts turns a ConfigError into exit code 1.
import { isIP } from "node:net";
import { z } from "zod";
import { MIN_IPV4_PREFIX, MIN_IPV6_PREFIX, parseAddressRange } from "./address-range.js";

/** The AUTH_SECRET placeholder of the repository's `.env.example` (a unit test keeps the two in step). */
export const ENV_EXAMPLE_AUTH_SECRET = "change-me-dev-only-not-a-secret-32-characters-minimum";
/** The AUTH_SECRET placeholder of `deploy/.env.example`. */
export const DEPLOY_EXAMPLE_AUTH_SECRET = "change-me-openssl-rand-hex-32";
/** Used only with NODE_ENV=test when AUTH_SECRET is unset; refused in production like every placeholder. */
export const TEST_AUTH_SECRET = "test-only-auth-secret-not-a-secret-for-vitest-runs";
export const MIN_AUTH_SECRET_LENGTH = 32;

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
const STORAGE_DRIVERS = ["s3", "fs", "off"] as const;
/** proxy-addr's named ranges, accepted in TRUST_PROXY next to addresses and CIDR ranges. */
const NAMED_PROXY_RANGES = new Set(["loopback", "linklocal", "uniquelocal"]);
/** Fragments that mark a secret as a placeholder whatever its length. */
const WEAK_SECRET_MARKERS = ["change-me", "changeme", "not-a-secret", "placeholder"];

/**
 * SMTP timeouts in milliseconds, added to SMTP_URL as query parameters unless the URL names them itself (nodemailer
 * reads numeric query parameters of a connection URL as transport options). Without them nodemailer waits up to
 * 2 minutes for a connection and 10 minutes on an idle socket, and an invitation holds a row lock for that long.
 */
export const SMTP_TIMEOUTS_MS = {
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 15_000,
  dnsTimeout: 10_000,
} as const;

export type NodeEnv = "development" | "test" | "production";

export interface Env {
  NODE_ENV: NodeEnv;
  HOST: string;
  PORT: number;
  APP_VERSION: string;
  LOG_LEVEL: (typeof LOG_LEVELS)[number];
  DATABASE_URL?: string;
  PGHOST?: string;
  PGPORT?: number;
  PGUSER?: string;
  PGPASSWORD?: string;
  PGDATABASE?: string;
  AUTH_SECRET: string;
  PUBLIC_WEB_URL: string;
  PUBLIC_API_URL: string;
  /** Browser origins allowed by CORS and by the Origin check (no trailing slash). */
  CORS_ORIGINS: string[];
  /** Addresses or CIDR ranges of the reverse proxy; empty = no proxy is trusted. Never `true`. */
  TRUST_PROXY: string[];
  /**
   * Addresses or CIDR ranges of the private network between the proxy and the api (the compose subnet); empty = none.
   * A client address resolved inside them, or inside TRUST_PROXY, is not an internet client (Docker's bridge gateway
   * stands in for every IPv6 client), so the auth module applies no per-address budget to it (SEC-12).
   */
  PROXY_NETWORK: string[];
  SMTP_URL?: string;
  MAIL_FROM: string;
  STORAGE_DRIVER: (typeof STORAGE_DRIVERS)[number];
  STORAGE_FS_DIR: string;
  STORAGE_QUOTA_BYTES: number;
  UPLOAD_MAX_BYTES: number;
  /** The reverse proxy's request body limit in bytes (Caddy's MAX_BODY_SIZE); unset without a proxy. */
  MAX_BODY_SIZE?: number;
  S3_ENDPOINT?: string;
  S3_REGION?: string;
  S3_BUCKET?: string;
  S3_ACCESS_KEY_ID?: string;
  S3_SECRET_ACCESS_KEY?: string;
  S3_FORCE_PATH_STYLE: boolean;
  AUDIT_RETENTION_MONTHS: number;
  DEMO_MODE: boolean;
  SEED_USER_PASSWORD?: string;
  /** ISO instant that pins the business clock (tests and e2e only). */
  FIXED_NOW?: string;
}

/** A refusal at boot; `variables` lists every offending name, the message never carries a value. */
export class ConfigError extends Error {
  readonly variables: string[];
  constructor(readonly issues: ReadonlyArray<{ variable: string; message: string }>) {
    super(`Invalid configuration: ${issues.map((i) => `${i.variable}: ${i.message}`).join("; ")}`);
    this.name = "ConfigError";
    this.variables = [...new Set(issues.map((i) => i.variable))];
  }
}

const boolean = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.enum(["true", "false", "1", "0", "yes", "no"]))
  .transform((v) => v === "true" || v === "1" || v === "yes");
const positiveInt = z.coerce.number().int().positive();
const port = z.coerce.number().int().min(0).max(65535);
const httpUrl = z.url({ protocol: /^https?$/ });

/** "a, b,,c" -> ["a","b","c"] */
function list(value: string): string[] {
  return value
    .split(",")
    .map((v) => v.trim())
    .filter((v) => v !== "");
}

/** An origin as the browser sends it: scheme, host and optional port, nothing else. */
export function isOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.origin === value;
  } catch {
    return false;
  }
}

/** An IP address, a CIDR range or one of proxy-addr's named ranges. */
export function isProxyRange(value: string): boolean {
  if (NAMED_PROXY_RANGES.has(value)) return true;
  const [address, bits, ...rest] = value.split("/");
  if (rest.length > 0 || !address) return false;
  const family = isIP(address);
  if (family === 0) return false;
  if (bits === undefined) return true;
  if (!/^[0-9]{1,3}$/.test(bits)) return false;
  return Number(bits) <= (family === 4 ? 32 : 128);
}

const originList = z
  .string()
  .transform(list)
  .refine((origins) => origins.every(isOrigin), { message: "must be a comma-separated list of origins (scheme://host[:port])" });

const proxyList = z
  .string()
  .transform(list)
  .refine((ranges) => ranges.every(isProxyRange), {
    message: "must list proxy addresses or CIDR ranges; `true` and host names are not accepted",
  })
  // The parsed form (address-range.ts): an entry is usable exactly as written or refused, never skipped later. The
  // message names the rule, not the entry.
  .superRefine((ranges, ctx) => {
    for (const range of ranges) {
      const parsed = parseAddressRange(range);
      if (!parsed.ok) ctx.addIssue({ code: "custom", message: `an entry ${parsed.reason} (widest: IPv4 /${MIN_IPV4_PREFIX}, IPv6 /${MIN_IPV6_PREFIX}; use the named range uniquelocal for all private addresses)` });
    }
  });

/** The raw schema: types and formats only. Defaults that depend on NODE_ENV and the cross-field rules come after. */
const RawEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).optional(),
  HOST: z.string().optional(),
  PORT: port.optional(),
  APP_VERSION: z.string().optional(),
  LOG_LEVEL: z.enum(LOG_LEVELS).optional(),
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, { message: "must be a postgres:// URL" })
    .optional(),
  PGHOST: z.string().optional(),
  PGPORT: port.optional(),
  PGUSER: z.string().optional(),
  PGPASSWORD: z.string().optional(),
  PGDATABASE: z.string().optional(),
  AUTH_SECRET: z.string().optional(),
  PUBLIC_WEB_URL: httpUrl.optional(),
  PUBLIC_API_URL: httpUrl.optional(),
  CORS_ORIGINS: originList.optional(),
  TRUST_PROXY: proxyList.optional(),
  PROXY_NETWORK: proxyList.optional(),
  SMTP_URL: z.url({ protocol: /^smtps?$/ }).optional(),
  MAIL_FROM: z.string().optional(),
  STORAGE_DRIVER: z.enum(STORAGE_DRIVERS).optional(),
  STORAGE_FS_DIR: z.string().optional(),
  STORAGE_QUOTA_BYTES: positiveInt.optional(),
  UPLOAD_MAX_BYTES: positiveInt.optional(),
  MAX_BODY_SIZE: z
    .string()
    .transform((value, ctx) => {
      const bytes = parseByteSize(value);
      if (bytes === null) {
        ctx.addIssue({ code: "custom", message: "must be a size such as 25MB, 30MiB or 26214400" });
        return z.NEVER;
      }
      return bytes;
    })
    .optional(),
  S3_ENDPOINT: httpUrl.optional(),
  S3_REGION: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: boolean.optional(),
  AUDIT_RETENTION_MONTHS: positiveInt.optional(),
  DEMO_MODE: boolean.optional(),
  SEED_USER_PASSWORD: z.string().optional(),
  FIXED_NOW: z.iso.datetime({ offset: true }).optional(),
});
type RawEnv = z.output<typeof RawEnvSchema>;

/** Only the variables the schema knows, with empty or blank values dropped (empty counts as unset). */
function pickDefined(raw: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(RawEnvSchema.shape)) {
    const value = raw[key];
    if (value !== undefined && value.trim() !== "") out[key] = value;
  }
  return out;
}

/** True when the secret is one of the repository placeholders or carries a placeholder marker. */
export function isPlaceholderSecret(secret: string): boolean {
  if (secret === ENV_EXAMPLE_AUTH_SECRET || secret === DEPLOY_EXAMPLE_AUTH_SECRET || secret === TEST_AUTH_SECRET) {
    return true;
  }
  const lower = secret.toLowerCase();
  return WEAK_SECRET_MARKERS.some((marker) => lower.includes(marker));
}

/** Room for the multipart framing around the one file of an upload request (boundaries, part headers, file name). */
export const MULTIPART_FRAMING_BYTES = 64 * 1024;

const SIZE_UNITS: Record<string, number> = {
  "": 1,
  b: 1,
  k: 1000,
  kb: 1000,
  m: 1000 ** 2,
  mb: 1000 ** 2,
  g: 1000 ** 3,
  gb: 1000 ** 3,
  kib: 1024,
  mib: 1024 ** 2,
  gib: 1024 ** 3,
};

/**
 * A size as Caddy reads `request_body max_size` (go-humanize: KB/MB/GB are powers of 1000, KiB/MiB/GiB of 1024, case
 * does not matter, a space before the unit is allowed); null when it is not one.
 */
export function parseByteSize(value: string): number | null {
  const match = /^\s*(\d+(?:\.\d+)?)\s*([a-z]*)\s*$/i.exec(value);
  if (!match) return null;
  const unit = SIZE_UNITS[(match[2] as string).toLowerCase()];
  if (unit === undefined) return null;
  const bytes = Math.floor(Number(match[1]) * unit);
  return bytes > 0 && Number.isSafeInteger(bytes) ? bytes : null;
}

/** A secret of one repeated character (`000…0`, the deploy example's S3 and Garage placeholders). */
function isRepeatedCharacter(secret: string): boolean {
  return secret.length > 0 && secret.split("").every((ch) => ch === secret[0]);
}

/**
 * SMTP_URL with the SMTP_TIMEOUTS_MS parameters appended where the URL does not set them. Only the query string is
 * touched: the user, password and host part stays byte-identical (no URL round trip that could re-encode it).
 */
export function withSmtpTimeouts(url: string): string {
  const hash = url.indexOf("#");
  const base = hash === -1 ? url : url.slice(0, hash);
  const fragment = hash === -1 ? "" : url.slice(hash);
  const question = base.indexOf("?");
  const head = question === -1 ? base : base.slice(0, question);
  const query = question === -1 ? "" : base.slice(question + 1);
  const present = new URLSearchParams(query);
  const missing = Object.entries(SMTP_TIMEOUTS_MS).filter(([name]) => !present.has(name));
  if (missing.length === 0) return url;
  const added = missing.map(([name, ms]) => `${name}=${ms}`).join("&");
  return `${head}?${query === "" ? "" : `${query}&`}${added}${fragment}`;
}

type Issue = { variable: string; message: string };

/** NODE_ENV-dependent defaults and every cross-field and production rule; throws one ConfigError with all issues. */
function finalize(raw: Partial<RawEnv> & Partial<Env>): Env {
  const issues: Issue[] = [];
  const mode: NodeEnv = raw.NODE_ENV ?? "development";
  const production = mode === "production";
  const required = (variable: keyof Env) => issues.push({ variable, message: "is required in production" });

  let authSecret = raw.AUTH_SECRET;
  if (authSecret === undefined && mode === "test") authSecret = TEST_AUTH_SECRET;
  if (authSecret === undefined || authSecret === "") {
    issues.push({ variable: "AUTH_SECRET", message: "is required" });
  } else if (authSecret.length < MIN_AUTH_SECRET_LENGTH) {
    issues.push({ variable: "AUTH_SECRET", message: `must be at least ${MIN_AUTH_SECRET_LENGTH} characters` });
  } else if (production && isPlaceholderSecret(authSecret)) {
    issues.push({ variable: "AUTH_SECRET", message: "is a placeholder value; generate one with `openssl rand -hex 32`" });
  }

  if (production) {
    if (raw.FIXED_NOW !== undefined) {
      issues.push({ variable: "FIXED_NOW", message: "must not be set in production (it pins the business clock)" });
    }
    if (raw.STORAGE_DRIVER === "fs") {
      issues.push({ variable: "STORAGE_DRIVER", message: "fs is for development and tests only; use s3 or off" });
    }
    if (!raw.PUBLIC_WEB_URL) required("PUBLIC_WEB_URL");
    if (!raw.PUBLIC_API_URL) required("PUBLIC_API_URL");
    if (!raw.CORS_ORIGINS || raw.CORS_ORIGINS.length === 0) required("CORS_ORIGINS");
    if (!raw.DATABASE_URL && !raw.PGHOST) {
      issues.push({ variable: "DATABASE_URL", message: "or PGHOST/PGUSER/PGPASSWORD/PGDATABASE is required in production" });
    }
    if (raw.PGPASSWORD !== undefined && isPlaceholderSecret(raw.PGPASSWORD)) {
      issues.push({ variable: "PGPASSWORD", message: "is a placeholder value; generate one with `openssl rand -hex 32`" });
    }
  }

  // SPEC §8, ADR-30: unset means s3 when S3_ENDPOINT is set, otherwise off. A server set up for S3 then either works
  // or refuses to boot below; it never runs with uploads silently off. An explicit STORAGE_DRIVER always wins.
  const storageDriver = raw.STORAGE_DRIVER ?? (raw.S3_ENDPOINT ? "s3" : "off");
  if (storageDriver === "s3") {
    const why =
      raw.STORAGE_DRIVER === "s3"
        ? "is required when STORAGE_DRIVER=s3"
        : "is required when S3_ENDPOINT is set (STORAGE_DRIVER defaults to s3; set STORAGE_DRIVER=off to run without uploads)";
    for (const variable of ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const) {
      if (!raw[variable]) issues.push({ variable, message: why });
    }
    const secret = raw.S3_SECRET_ACCESS_KEY;
    if (production && secret && (isPlaceholderSecret(secret) || isRepeatedCharacter(secret))) {
      issues.push({ variable: "S3_SECRET_ACCESS_KEY", message: "is a placeholder value; generate one with `openssl rand -hex 32`" });
    }
  }

  // An upload the api accepts must also pass the proxy in front of it (SPEC §8: 20 MiB per file, Caddy 25MB).
  const uploadMaxBytes = raw.UPLOAD_MAX_BYTES ?? 20 * 1024 ** 2;
  if (raw.MAX_BODY_SIZE !== undefined && uploadMaxBytes + MULTIPART_FRAMING_BYTES > raw.MAX_BODY_SIZE) {
    issues.push({
      variable: "UPLOAD_MAX_BYTES",
      message: "plus 64 KiB of multipart framing exceeds MAX_BODY_SIZE (the proxy's body limit); lower it or raise MAX_BODY_SIZE",
    });
  }

  if (issues.length > 0) throw new ConfigError(issues);

  const publicWebUrl = raw.PUBLIC_WEB_URL ?? "http://localhost:3000";
  return {
    NODE_ENV: mode,
    HOST: raw.HOST ?? "0.0.0.0",
    PORT: raw.PORT ?? 8080,
    APP_VERSION: raw.APP_VERSION ?? "0.0.0",
    LOG_LEVEL: raw.LOG_LEVEL ?? (mode === "test" ? "silent" : "info"),
    DATABASE_URL: raw.DATABASE_URL,
    PGHOST: raw.PGHOST,
    PGPORT: raw.PGPORT,
    PGUSER: raw.PGUSER,
    PGPASSWORD: raw.PGPASSWORD,
    PGDATABASE: raw.PGDATABASE,
    AUTH_SECRET: authSecret as string,
    PUBLIC_WEB_URL: publicWebUrl,
    PUBLIC_API_URL: raw.PUBLIC_API_URL ?? "http://localhost:8080",
    CORS_ORIGINS: raw.CORS_ORIGINS ?? [new URL(publicWebUrl).origin],
    TRUST_PROXY: raw.TRUST_PROXY ?? [],
    PROXY_NETWORK: raw.PROXY_NETWORK ?? [],
    SMTP_URL: raw.SMTP_URL ? withSmtpTimeouts(raw.SMTP_URL) : raw.SMTP_URL,
    MAIL_FROM: raw.MAIL_FROM ?? "Nomodesk <no-reply@nomodesk.localhost>",
    STORAGE_DRIVER: storageDriver,
    STORAGE_FS_DIR: raw.STORAGE_FS_DIR ?? ".data/attachments",
    STORAGE_QUOTA_BYTES: raw.STORAGE_QUOTA_BYTES ?? 5 * 1024 ** 3,
    UPLOAD_MAX_BYTES: uploadMaxBytes,
    MAX_BODY_SIZE: raw.MAX_BODY_SIZE,
    S3_ENDPOINT: raw.S3_ENDPOINT,
    S3_REGION: raw.S3_REGION,
    S3_BUCKET: raw.S3_BUCKET,
    S3_ACCESS_KEY_ID: raw.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: raw.S3_SECRET_ACCESS_KEY,
    S3_FORCE_PATH_STYLE: raw.S3_FORCE_PATH_STYLE ?? true,
    AUDIT_RETENTION_MONTHS: raw.AUDIT_RETENTION_MONTHS ?? 24,
    DEMO_MODE: raw.DEMO_MODE ?? false,
    SEED_USER_PASSWORD: raw.SEED_USER_PASSWORD,
    FIXED_NOW: raw.FIXED_NOW,
  };
}

/**
 * Parses the environment, applies typed overrides (tests: `buildApp({ config })`; a key present with `undefined`
 * unsets that variable), then the defaults and the production refusals. Throws a ConfigError naming every offending
 * variable; values never appear in the message.
 */
export function loadConfig(
  raw: Record<string, string | undefined> = process.env,
  overrides: Partial<Env> = {},
): Env {
  const parsed = RawEnvSchema.safeParse(pickDefined(raw));
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((issue) => ({
        variable: String(issue.path[0] ?? "environment"),
        message: issue.code === "custom" ? issue.message : `is invalid (${issue.code})`,
      })),
    );
  }
  return finalize({ ...parsed.data, ...overrides });
}
