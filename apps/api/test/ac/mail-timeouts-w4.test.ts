// Wave 4 acceptance tests of the time limits of the SMTP client (SPEC §6, ADR-36): the three limits are code constants, and
// a mailer built for an SMTP_URL whose server accepts the connection and never sends a byte gives up, closes the connection
// and rejects the send, instead of waiting for minutes. New exports are read from the module namespace, so a missing export
// is an assertion and not an import error. A local TCP server stands in for the mail server; nothing leaves the machine.
import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import * as mailerModule from "../../src/modules/mail/mailer.js";
import type { Mailer } from "../../src/modules/mail/mailer.js";

type ResolveMailer = (config: { SMTP_URL: string; MAIL_FROM: string }, injected?: unknown, options?: unknown) => Mailer;

interface SilentServer {
  url: string;
  /** Resolves when a connection that the server accepted has been closed. */
  closed: Promise<void>;
  connections(): number;
  close(): Promise<void>;
}

async function silentServer(): Promise<SilentServer> {
  const sockets = new Set<net.Socket>();
  let accepted = 0;
  let markClosed: () => void = () => {};
  const closed = new Promise<void>((resolve) => (markClosed = resolve));
  const server = net.createServer((socket) => {
    accepted += 1;
    sockets.add(socket);
    socket.on("error", () => {});
    socket.once("close", () => {
      sockets.delete(socket);
      markClosed();
    });
    // Accepts the connection and never sends a byte.
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as net.AddressInfo;
  return {
    url: `smtp://127.0.0.1:${port}`,
    closed,
    connections: () => accepted,
    close() {
      for (const socket of sockets) socket.destroy();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

const within = <T>(promise: Promise<T>, ms: number): Promise<T | "timeout"> =>
  Promise.race([promise, new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), ms))]);

let server: SilentServer | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

describe("AC-MAIL-2: the SMTP client gives up", () => {
  it("AC-MAIL-2: MAIL_TIMEOUTS is exactly 10000 ms to connect, 10000 ms for the greeting and 15000 ms of silence on an open connection", () => {
    expect((mailerModule as Record<string, unknown>).MAIL_TIMEOUTS).toEqual({ connectionMs: 10_000, greetingMs: 10_000, socketMs: 15_000 });
  });

  it("AC-MAIL-2: with each limit set to 200 ms a send to a server that never speaks rejects within 2 seconds and the server sees its connection closed", async () => {
    server = await silentServer();
    const resolveMailer = mailerModule.resolveMailer as unknown as ResolveMailer;
    const mailer = resolveMailer(
      { SMTP_URL: server.url, MAIL_FROM: "Nomodesk <no-reply@nomodesk.example.test>" },
      undefined,
      { timeouts: { connectionMs: 200, greetingMs: 200, socketMs: 200 } },
    );
    const started = Date.now();
    const outcome = await within(
      mailer.send({ to: "guest@office.example.test", template: "invite", data: { url: "https://web.example.test/set-password?token=not-a-secret" } }).then(
        () => "sent" as const,
        () => "rejected" as const,
      ),
      2_000,
    );
    expect(outcome, "the send rejects within 2 seconds").toBe("rejected");
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(server.connections(), "the mailer connected to the server").toBeGreaterThanOrEqual(1);
    expect(await within(server.closed, 2_000), "the server sees the connection closed").not.toBe("timeout");
  });
});
