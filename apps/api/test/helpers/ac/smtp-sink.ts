// A minimal SMTP server for tests: accepts every message on a free local port, keeps the raw bytes and a decoded view
// (subject, plain-text part, HTML part, links). It stands in for the mail provider (SMTP_URL), so a test reads what a
// real mailbox would have received, whatever the application's mailer is called. No third party is contacted.
import net from "node:net";

export interface MimePart {
  contentType: string;
  /** Decoded text of the part (UTF-8). */
  text: string;
}

export interface CapturedMail {
  /** Envelope sender and recipients (MAIL FROM / RCPT TO). */
  from: string;
  to: string[];
  /** The message exactly as received. */
  raw: string;
  /** Header fields, lower-case names, encoded words decoded. */
  headers: Record<string, string>;
  subject: string;
  /** Every leaf part, decoded. */
  parts: MimePart[];
  /** The first text/plain part, or null. */
  text: string | null;
  /** The first text/html part, or null. */
  html: string | null;
  /** Every http(s) URL in the decoded parts. */
  urls: string[];
}

export interface SmtpSink {
  /** `smtp://127.0.0.1:<port>`, for SMTP_URL. */
  url: string;
  mails: CapturedMail[];
  /** Resolves when at least `count` messages have arrived; rejects after `timeoutMs`. */
  waitFor(count: number, timeoutMs?: number): Promise<CapturedMail[]>;
  clear(): void;
  close(): Promise<void>;
}

// --- MIME decoding -------------------------------------------------------------------------------------------------

function decodeQuotedPrintable(input: string): Buffer {
  const joined = input.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < joined.length; i += 1) {
    const ch = joined.charAt(i);
    if (ch === "=" && /^[0-9A-Fa-f]{2}$/.test(joined.slice(i + 1, i + 3))) {
      bytes.push(Number.parseInt(joined.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(...Buffer.from(ch, "utf8"));
    }
  }
  return Buffer.from(bytes);
}

function decodeBody(body: string, encoding: string): string {
  const enc = encoding.trim().toLowerCase();
  if (enc === "base64") return Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
  if (enc === "quoted-printable") return decodeQuotedPrintable(body).toString("utf8");
  return body;
}

/** RFC 2047 encoded words (`=?UTF-8?B?…?=` and `=?UTF-8?Q?…?=`); whitespace between adjacent words is dropped. */
export function decodeEncodedWords(value: string): string {
  const collapsed = value.replace(/(\?=)\s+(=\?)/g, "$1$2");
  return collapsed.replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_match, _charset: string, kind: string, text: string) => {
    if (kind.toLowerCase() === "b") return Buffer.from(text, "base64").toString("utf8");
    const bytes = decodeQuotedPrintable(text.replace(/_/g, " "));
    return bytes.toString("utf8");
  });
}

function splitEntity(raw: string): { headers: Record<string, string>; body: string } {
  const normalised = raw.replace(/\r?\n/g, "\r\n");
  const at = normalised.indexOf("\r\n\r\n");
  const head = at === -1 ? normalised : normalised.slice(0, at);
  const body = at === -1 ? "" : normalised.slice(at + 4);
  const unfolded = head.replace(/\r\n[ \t]+/g, " ");
  const headers: Record<string, string> = {};
  for (const line of unfolded.split("\r\n")) {
    const colon = line.indexOf(":");
    if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  return { headers, body };
}

function collectParts(raw: string, out: MimePart[]): void {
  const { headers, body } = splitEntity(raw);
  const contentType = headers["content-type"] ?? "text/plain";
  const type = (contentType.split(";")[0] ?? "").trim().toLowerCase();
  if (type.startsWith("multipart/")) {
    const boundary = /boundary="?([^";\s]+)"?/i.exec(contentType)?.[1];
    if (!boundary) return;
    const delimiter = `--${boundary}`;
    for (const chunk of body.split(delimiter).slice(1)) {
      if (chunk.startsWith("--")) break;
      collectParts(chunk.replace(/^\r\n/, ""), out);
    }
    return;
  }
  out.push({ contentType: type, text: decodeBody(body, headers["content-transfer-encoding"] ?? "7bit") });
}

export function parseMail(raw: string, from: string, to: string[]): CapturedMail {
  const { headers: rawHeaders } = splitEntity(raw);
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(rawHeaders)) headers[name] = decodeEncodedWords(value);
  const parts: MimePart[] = [];
  collectParts(raw, parts);
  const urls = parts.flatMap((part) => part.text.match(/https?:\/\/[^\s"'<>)\]]+/g) ?? []);
  return {
    from,
    to,
    raw,
    headers,
    subject: headers.subject ?? "",
    parts,
    text: parts.find((p) => p.contentType === "text/plain")?.text ?? null,
    html: parts.find((p) => p.contentType === "text/html")?.text ?? null,
    urls,
  };
}

// --- The server ----------------------------------------------------------------------------------------------------

const address = (argument: string): string => /<([^>]*)>/.exec(argument)?.[1] ?? argument.trim();

export async function startSmtpSink(): Promise<SmtpSink> {
  const mails: CapturedMail[] = [];
  const waiters: Array<{ count: number; resolve: (m: CapturedMail[]) => void }> = [];
  const sockets = new Set<net.Socket>();

  const deliver = (mail: CapturedMail) => {
    mails.push(mail);
    for (const waiter of [...waiters]) {
      if (mails.length >= waiter.count) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve([...mails]);
      }
    }
  };

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    let buffer = "";
    let inData = false;
    let data = "";
    let from = "";
    let to: string[] = [];
    const reply = (line: string) => socket.write(`${line}\r\n`);
    reply("220 sink.test ESMTP ready");

    const handleLine = (line: string) => {
      const upper = line.toUpperCase();
      if (upper.startsWith("EHLO")) {
        socket.write("250-sink.test\r\n250-8BITMIME\r\n250 SIZE 10485760\r\n");
      } else if (upper.startsWith("HELO")) reply("250 sink.test");
      else if (upper.startsWith("MAIL FROM")) {
        from = address(line.slice(9));
        to = [];
        reply("250 ok");
      } else if (upper.startsWith("RCPT TO")) {
        to.push(address(line.slice(7)));
        reply("250 ok");
      } else if (upper === "DATA") {
        inData = true;
        data = "";
        reply("354 end with <CRLF>.<CRLF>");
      } else if (upper === "RSET") {
        from = "";
        to = [];
        reply("250 ok");
      } else if (upper === "NOOP") reply("250 ok");
      else if (upper === "QUIT") {
        reply("221 bye");
        socket.end();
      } else reply("502 not implemented");
    };

    socket.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("binary");
      for (;;) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end === -1) return;
          data += buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          inData = false;
          const text = Buffer.from(data.replace(/^\.\./gm, "."), "binary").toString("utf8");
          deliver(parseMail(text, from, to));
          reply("250 queued");
        } else {
          const eol = buffer.indexOf("\r\n");
          if (eol === -1) return;
          const line = buffer.slice(0, eol);
          buffer = buffer.slice(eol + 2);
          handleLine(line);
        }
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as net.AddressInfo;

  return {
    url: `smtp://127.0.0.1:${port}`,
    mails,
    waitFor(count, timeoutMs = 10_000) {
      if (mails.length >= count) return Promise.resolve([...mails]);
      return new Promise<CapturedMail[]>((resolve, reject) => {
        const waiter = { count, resolve: (m: CapturedMail[]) => (clearTimeout(timer), resolve(m)) };
        const timer = setTimeout(() => {
          waiters.splice(waiters.indexOf(waiter), 1);
          reject(new Error(`expected ${count} captured mail(s), got ${mails.length}`));
        }, timeoutMs);
        waiters.push(waiter);
      });
    },
    clear() {
      mails.length = 0;
    },
    close() {
      for (const socket of sockets) socket.destroy();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
