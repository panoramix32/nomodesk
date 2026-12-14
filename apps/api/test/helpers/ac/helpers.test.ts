// The acceptance-test helpers behave as the wave 1 tests rely on: the SMTP sink decodes a Greek multipart message, the
// cookie parser reads Set-Cookie attributes, the identical-answer comparison ignores only the request id. These are
// pins on the helpers (not acceptance criteria) and run without a database.
import net from "node:net";
import { describe, expect, it } from "vitest";
import { bodyWithoutRequestId, sessionCookie, setCookies } from "./http.js";
import { decodeEncodedWords, parseMail, startSmtpSink } from "./smtp-sink.js";

const quotedPrintable = (text: string) =>
  [...Buffer.from(text, "utf8")].map((b) => (b < 128 && b !== 61 ? String.fromCharCode(b) : `=${b.toString(16).toUpperCase().padStart(2, "0")}`)).join("");

const message = [
  "From: Nomodesk <no-reply@nomodesk.example.test>",
  "To: nikos@office.example.test",
  `Subject: =?UTF-8?B?${Buffer.from("Επαναφορά κωδικού", "utf8").toString("base64")}?=`,
  'Content-Type: multipart/alternative; boundary="b1"',
  "",
  "--b1",
  'Content-Type: text/plain; charset="utf-8"',
  "Content-Transfer-Encoding: quoted-printable",
  "",
  `${quotedPrintable("Γειά σου, πάτησε https://web.example.test/reset-password?token=abc")}`,
  "--b1",
  "Content-Type: text/html; charset=utf-8",
  "Content-Transfer-Encoding: base64",
  "",
  Buffer.from('<a href="https://web.example.test/reset-password?token=abc">σύνδεσμος</a>', "utf8").toString("base64"),
  "--b1--",
  "",
].join("\r\n");

function sendMail(port: number, data: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    const script = ["EHLO client.test", "MAIL FROM:<no-reply@nomodesk.example.test>", "RCPT TO:<nikos@office.example.test>", "DATA"];
    let step = 0;
    let buffer = "";
    socket.on("data", (chunk: Buffer) => {
      buffer += chunk.toString();
      while (buffer.includes("\r\n")) {
        const line = buffer.slice(0, buffer.indexOf("\r\n"));
        buffer = buffer.slice(buffer.indexOf("\r\n") + 2);
        if (/^\d{3}-/.test(line)) continue;
        if (step < script.length) socket.write(`${script[step++]}\r\n`);
        else if (step === script.length) {
          step += 1;
          socket.write(`${data}\r\n.\r\n`);
        } else if (line.startsWith("250")) {
          socket.write("QUIT\r\n");
          resolve();
        }
      }
    });
    socket.on("error", reject);
  });
}

describe("test helpers: SMTP sink", () => {
  it("captures a message and decodes the subject, both parts, the recipients and the links", async () => {
    const sink = await startSmtpSink();
    try {
      await sendMail(Number(new URL(sink.url).port), message);
      const [mail] = await sink.waitFor(1);
      expect(mail?.to).toEqual(["nikos@office.example.test"]);
      expect(mail?.subject).toBe("Επαναφορά κωδικού");
      expect(mail?.text).toContain("Γειά σου");
      expect(mail?.html).toContain("σύνδεσμος");
      expect(mail?.urls).toContain("https://web.example.test/reset-password?token=abc");
    } finally {
      await sink.close();
    }
  });

  it("decodes RFC 2047 words split over two header segments", () => {
    const first = Buffer.from("Επαναφορά ", "utf8").toString("base64");
    const second = Buffer.from("κωδικού", "utf8").toString("base64");
    expect(decodeEncodedWords(`=?UTF-8?B?${first}?= =?UTF-8?B?${second}?=`)).toBe("Επαναφορά κωδικού");
    expect(parseMail("Subject: plain\r\n\r\nbody", "a@b.test", ["c@d.test"]).text).toBe("body");
  });
});

describe("test helpers: cookies and bodies", () => {
  it("reads Set-Cookie attributes and picks the session cookie", () => {
    const res = { headers: { "set-cookie": ["app.session_token=abc.def; Max-Age=43200; Path=/; HttpOnly; SameSite=Lax"] } };
    const [cookie] = setCookies(res);
    expect(cookie).toMatchObject({ name: "app.session_token", value: "abc.def" });
    expect(cookie?.attributes).toMatchObject({ path: "/", httponly: true, samesite: "Lax" });
    expect(sessionCookie(res)?.name).toBe("app.session_token");
    expect(sessionCookie({ headers: { "set-cookie": "app.session_token=; Max-Age=0; Path=/" } })).toBeNull();
  });

  it("compares answers without the request id only", () => {
    expect(bodyWithoutRequestId({ body: JSON.stringify({ code: "x", requestId: "r1" }) })).toEqual({ code: "x" });
    expect(bodyWithoutRequestId({ body: "" })).toBeNull();
  });
});
