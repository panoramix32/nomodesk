import net from "node:net";
import { describe, expect, it } from "vitest";
import {
  CapturingMailer,
  DisabledMailer,
  MAIL_TIMEOUTS,
  MailDisabledError,
  SmtpMailer,
  smtpTransportOptions,
  isMailer,
  renderMail,
  resolveMailer,
} from "./mailer.js";
import { escapeHtml } from "./templates/el/index.js";

const GREEK = /[Ͱ-Ͽἀ-῿]/;
const URL_PATTERN = /https?:\/\/[^\s"'<>)\]]+/g;
const LINK = "https://web.example.test/reset-password?token=abc_DEF-123";

describe("mail templates", () => {
  for (const template of ["reset", "invite"] as const) {
    it(`${template}: Greek subject and text, an HTML part, and the given link is the only URL`, () => {
      const mail = renderMail({ to: "a@example.test", template, data: { url: LINK } });
      expect(mail.subject).toMatch(GREEK);
      expect(mail.text).toMatch(GREEK);
      expect(mail.html).toContain('lang="el"');
      const urls = [...(mail.text.match(URL_PATTERN) ?? []), ...(mail.html.match(URL_PATTERN) ?? [])];
      expect(urls.length).toBeGreaterThan(0);
      expect(new Set(urls)).toEqual(new Set([LINK]));
    });
  }

  it("the reset mail mentions the 60-minute validity and the invitation the 7 days", () => {
    expect(renderMail({ to: "a@example.test", template: "reset", data: { url: LINK } }).text).toContain("60 λεπτά");
    expect(renderMail({ to: "a@example.test", template: "invite", data: { url: LINK } }).text).toContain("7 ημέρες");
  });

  it("escapes the link inside the HTML part", () => {
    const mail = renderMail({
      to: "a@example.test",
      template: "invite",
      data: { url: "https://w.example.test/r?a=1&b=<2>" },
    });
    expect(mail.html).toContain('href="https://w.example.test/r?a=1&amp;b=&lt;2&gt;"');
    expect(escapeHtml(`"'`)).toBe("&quot;&#39;");
  });

  it("refuses a missing or non-http link and an unknown template", () => {
    expect(() => renderMail({ to: "a@example.test", template: "reset", data: {} })).toThrow(TypeError);
    expect(() => renderMail({ to: "a@example.test", template: "reset", data: { url: "javascript:alert(1)" } })).toThrow(
      TypeError,
    );
    expect(() => renderMail({ to: "a@example.test", template: "other" as "reset", data: { url: LINK } })).toThrow(
      TypeError,
    );
  });
});

describe("mailers", () => {
  it("the capturing mailer keeps rendered mails and can be cleared", async () => {
    const mailer = new CapturingMailer();
    await mailer.send({ to: "a@example.test", template: "reset", data: { url: LINK } });
    expect(mailer.enabled).toBe(true);
    expect(mailer.last()?.to).toBe("a@example.test");
    expect(mailer.last()?.template).toBe("reset");
    mailer.clear();
    expect(mailer.sent).toHaveLength(0);
  });

  it("a disabled mailer (or a capturing one built disabled) refuses to send", async () => {
    await expect(new DisabledMailer().send()).rejects.toBeInstanceOf(MailDisabledError);
    const off = new CapturingMailer(false);
    await expect(off.send({ to: "a@example.test", template: "reset", data: { url: LINK } })).rejects.toBeInstanceOf(
      MailDisabledError,
    );
    expect(off.sent).toHaveLength(0);
  });

  it("the SMTP mailer hands the rendered parts and the sender to its transport", async () => {
    const sent: unknown[] = [];
    const mailer = new SmtpMailer("Nomodesk <no-reply@example.test>", {
      sendMail: async (mail) => {
        sent.push(mail);
        return {};
      },
    });
    await mailer.send({ to: "b@example.test", template: "invite", data: { url: LINK } });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ from: "Nomodesk <no-reply@example.test>", to: "b@example.test" });
    expect((sent[0] as { text: string }).text).toContain(LINK);
  });

  it("resolveMailer prefers an injected mailer, else SMTP when SMTP_URL is set, else disabled", () => {
    const injected = new CapturingMailer();
    expect(resolveMailer({ SMTP_URL: undefined, MAIL_FROM: "x" }, injected)).toBe(injected);
    expect(resolveMailer({ SMTP_URL: undefined, MAIL_FROM: "x" }).enabled).toBe(false);
    expect(resolveMailer({ SMTP_URL: "smtp://127.0.0.1:2525", MAIL_FROM: "x" })).toBeInstanceOf(SmtpMailer);
    expect(() => resolveMailer({ SMTP_URL: undefined, MAIL_FROM: "x" }, { send: "no" })).toThrow(TypeError);
    expect(isMailer({ send: async () => {}, enabled: false })).toBe(true);
    expect(isMailer(null)).toBe(false);
  });
});

describe("SMTP time limits", () => {
  it("puts the three limits into the one transport options object, overrides limit by limit", () => {
    expect(smtpTransportOptions("smtp://mail.example.test:25")).toEqual({
      url: "smtp://mail.example.test:25",
      connectionTimeout: MAIL_TIMEOUTS.connectionMs,
      greetingTimeout: MAIL_TIMEOUTS.greetingMs,
      socketTimeout: MAIL_TIMEOUTS.socketMs,
    });
    expect(smtpTransportOptions("smtp://m.example.test", { socketMs: 500, greetingMs: undefined })).toMatchObject({
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 500,
    });
  });

  it("refuses a limit that is not a positive number", () => {
    expect(() => smtpTransportOptions("smtp://m.example.test", { connectionMs: 0 })).toThrow(RangeError);
    expect(() => smtpTransportOptions("smtp://m.example.test", { socketMs: Number.NaN })).toThrow(RangeError);
  });

  it("keeps the constants frozen", () => {
    expect(Object.isFrozen(MAIL_TIMEOUTS)).toBe(true);
  });

  it("a mailer built for a port nobody listens on rejects the send", async () => {
    const probe = net.createServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", () => resolve()));
    const { port } = probe.address() as net.AddressInfo;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    const mailer = resolveMailer({ SMTP_URL: `smtp://127.0.0.1:${port}`, MAIL_FROM: "x@example.test" }, undefined, {
      timeouts: { connectionMs: 500, greetingMs: 500, socketMs: 500 },
    });
    await expect(mailer.send({ to: "b@example.test", template: "invite", data: { url: LINK } })).rejects.toBeInstanceOf(
      Error,
    );
  });
});
