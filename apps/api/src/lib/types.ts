// Shared types of the API foundation and the Fastify augmentation that makes `app.config`, `app.db`, `request.auth`
// and the registries typed in every module.
import type { AuthLevel } from "@nomodesk/shared";
import type { FastifyRequest } from "fastify";
import type { Env } from "../config/env.js";
import type { Db } from "../db/client.js";
import type { AuditRecorder } from "./audit.js";
import type { Clock } from "./clock.js";

/** Who is calling (SPEC §6), resolved from the session; a person with `active = false` resolves to null. */
export interface AuthContext {
  personId: string;
  practiceId: string;
  isAdmin: boolean;
  authUserId: string;
}

/** Resolves the caller of a request; null = no valid session. The auth module (T-6) installs the real one. */
export type SessionResolver = (request: FastifyRequest) => Promise<AuthContext | null>;

export type HealthState = "ok" | "off" | "error";
export type HealthCheck = () => Promise<HealthState>;

export interface HealthReport {
  status: "ok" | "degraded";
  checks: Record<string, HealthState>;
}

export interface HealthRegistry {
  /** Adds a named check (`db` is built in; T-16 adds `storage`). A name can be registered once. */
  register(name: string, check: HealthCheck): void;
  /** Runs every check with a deadline; `ok` and `off` are healthy, anything else (or a throw) is `error`. */
  run(): Promise<HealthReport>;
  names(): string[];
}

export type JobHandler = () => Promise<void>;

export interface JobDefinition {
  name: string;
  cron: string;
  handler: JobHandler;
}

export interface JobRegistry {
  /** Declares a scheduled job (cron in Europe/Athens). Handlers are plain functions; tests call them directly. */
  register(name: string, cron: string, handler: JobHandler): void;
  list(): JobDefinition[];
  /** Starts pg-boss and schedules every registered job (server.ts only; tests never start it). */
  start(): Promise<void>;
  stop(): Promise<void>;
  readonly started: boolean;
}

/** Collaborators a test can inject through `buildApp`; modules read them before building their own. */
export interface InjectedServices {
  mailer?: unknown;
  storage?: unknown;
  authLimits?: unknown;
}

declare module "fastify" {
  interface FastifyInstance {
    config: Env;
    clock: Clock;
    db: Db;
    audit: AuditRecorder;
    health: HealthRegistry;
    jobs: JobRegistry;
    injected: InjectedServices;
    /** Installs the session resolver; ignored when the app was built with a `sessionResolver` override. */
    setSessionResolver(resolver: SessionResolver): void;
    /** Installs the audit recorder; ignored when the app was built with an `audit` override. */
    setAuditRecorder(recorder: AuditRecorder): void;
  }

  interface FastifyRequest {
    /** The caller on `user` and `admin` routes; null on public routes and before authentication. */
    auth: AuthContext | null;
  }

  interface FastifyContextConfig {
    /** Set by defineRoute from the contract entry; a route without it is treated as `user` (default deny). */
    auth?: AuthLevel;
  }
}
