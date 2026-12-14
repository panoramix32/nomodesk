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
    await this.transport.sendMail({ from: this.from, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html });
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

/** The mailer of an app: the injected one (tests), SMTP when SMTP_URL is set, otherwise disabled. */
export function resolveMailer(config: Pick<Env, "SMTP_URL" | "MAIL_FROM">, injected?: unknown): Mailer {
  if (injected !== undefined) {
    if (!isMailer(injected)) throw new TypeError("the injected mailer must have send() and enabled");
    return injected;
  }
  if (!config.SMTP_URL) return new DisabledMailer();
  // nodemailer logs nothing unless a logger is configured, so no recipient or link reaches the logs.
  const transport = nodemailer.createTransport(config.SMTP_URL);
  return new SmtpMailer(config.MAIL_FROM, transport);
}
