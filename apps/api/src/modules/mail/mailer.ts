// The mailer (SPEC §6, §10): Greek templates sent over SMTP_URL. Without SMTP_URL mail is disabled (`enabled: false`):
// callers check the flag and never attempt a send (an invitation then answers `inviteSent: false`). Tests inject a
// `CapturingMailer` through `buildApp({ mailer })`, which `resolveMailer` prefers over building its own.
// A message never reaches the logs: no recipient, no subject, no link.
import nodemailer from "nodemailer";
import type { Env } from "../../config/env.js";
import { inviteMail, resetMail, type LinkMailData, type RenderedMail } from "./templates/el/index.js";

export type MailTemplate = "reset" | "invite";

export interface MailMessage {
  to: string;
  template: MailTemplate;
  /** Template data; `reset` and `invite` need `{ url }`. */
  data: object;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
  readonly enabled: boolean;
}

/** A rendered mail as it leaves the mailer. */
export interface OutgoingMail extends RenderedMail {
  to: string;
  template: MailTemplate;
}

/** Thrown by a send on a disabled mailer; callers check `enabled` first, so this marks a programming error. */
export class MailDisabledError extends Error {
  constructor() {
    super("mail is disabled (SMTP_URL is not set)");
    this.name = "MailDisabledError";
  }
}

function linkData(template: MailTemplate, data: object): LinkMailData {
  const url = (data as { url?: unknown }).url;
  if (typeof url !== "string" || !/^https?:\/\//.test(url)) {
    throw new TypeError(`mail template "${template}" needs data.url (an http(s) URL)`);
  }
  return { url };
}

/** Renders a message with its Greek template. */
export function renderMail(message: MailMessage): OutgoingMail {
  const rendered =
    message.template === "reset"
      ? resetMail(linkData("reset", message.data))
      : message.template === "invite"
        ? inviteMail(linkData("invite", message.data))
        : null;
  if (!rendered) throw new TypeError(`unknown mail template "${String(message.template)}"`);
  return { ...rendered, to: message.to, template: message.template };
}

/** Mail is off: `enabled` is false and a send is refused. */
export class DisabledMailer implements Mailer {
  readonly enabled = false;
  async send(): Promise<void> {
    throw new MailDisabledError();
  }
}

/** Keeps every rendered mail in memory (tests, and the seed's dry runs). */
export class CapturingMailer implements Mailer {
  readonly sent: OutgoingMail[] = [];
  constructor(readonly enabled: boolean = true) {}

  async send(message: MailMessage): Promise<void> {
    if (!this.enabled) throw new MailDisabledError();
    this.sent.push(renderMail(message));
  }

  last(): OutgoingMail | undefined {
    return this.sent.at(-1);
  }

  clear(): void {
    this.sent.length = 0;
  }
}

interface Transport {
  sendMail(mail: { from: string; to: string; subject: string; text: string; html: string }): Promise<unknown>;
}

/** Sends over SMTP with nodemailer; `transport` is replaceable for unit tests. */
export class SmtpMailer implements Mailer {
  readonly enabled = true;
  constructor(
    private readonly from: string,
    private readonly transport: Transport,
  ) {}

  async send(message: MailMessage): Promise<void> {
    const mail = renderMail(message);
    await this.transport.sendMail({
      from: this.from,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    });
  }
}

export function isMailer(value: unknown): value is Mailer {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Mailer).send === "function" &&
    typeof (value as Mailer).enabled === "boolean"
  );
}

/**
 * The time limits of the SMTP client (SPEC §6, ADR-36): to open the connection, to wait for the server's greeting, and of
 * silence on an open connection. Code constants, not environment variables. With them a send gives up after 35 s at most,
 * so a silent mail server cannot hold the invited person's row share-locked for minutes.
 */
export const MAIL_TIMEOUTS = Object.freeze({ connectionMs: 10_000, greetingMs: 10_000, socketMs: 15_000 });

export type MailTimeouts = { connectionMs: number; greetingMs: number; socketMs: number };

export interface ResolveMailerOptions {
  /** Overrides of single limits (tests); the others keep their `MAIL_TIMEOUTS` value. */
  timeouts?: Partial<MailTimeouts>;
}

/**
 * The nodemailer transport options for `url`: one options object, because nodemailer reads its time limits from the
 * transport options only (a second argument of `createTransport` holds message defaults and is ignored for them). A
 * limit set in the URL's query string wins over these, as nodemailer merges the URL last.
 */
export function smtpTransportOptions(
  url: string,
  timeouts: Partial<MailTimeouts> = {},
): { url: string; connectionTimeout: number; greetingTimeout: number; socketTimeout: number } {
  const limits = { ...MAIL_TIMEOUTS, ...definedOnly(timeouts) };
  return {
    url,
    connectionTimeout: limits.connectionMs,
    greetingTimeout: limits.greetingMs,
    socketTimeout: limits.socketMs,
  };
}

function definedOnly(timeouts: Partial<MailTimeouts>): Partial<MailTimeouts> {
  const out: Partial<MailTimeouts> = {};
  for (const key of ["connectionMs", "greetingMs", "socketMs"] as const) {
    const value = timeouts[key];
    if (value !== undefined) {
      if (!Number.isFinite(value) || value <= 0)
        throw new RangeError(`mail time limit ${key} must be a positive number`);
      out[key] = value;
    }
  }
  return out;
}

/** The mailer of an app: the injected one (tests), SMTP when SMTP_URL is set, otherwise disabled. */
export function resolveMailer(
  config: Pick<Env, "SMTP_URL" | "MAIL_FROM">,
  injected?: unknown,
  options: ResolveMailerOptions = {},
): Mailer {
  if (injected !== undefined) {
    if (!isMailer(injected)) throw new TypeError("the injected mailer must have send() and enabled");
    return injected;
  }
  if (!config.SMTP_URL) return new DisabledMailer();
  // nodemailer logs nothing unless a logger is configured, so no recipient or link reaches the logs.
  const transport = nodemailer.createTransport(smtpTransportOptions(config.SMTP_URL, options.timeouts));
  return new SmtpMailer(config.MAIL_FROM, transport);
}
