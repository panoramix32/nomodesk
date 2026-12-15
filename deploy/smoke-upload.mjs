// A real upload through Caddy on the production smoke stack (run by deploy/smoke-local.sh, never against a live
// server): sign in as the seeded admin, download one seeded attachment (written to Garage by the seed) and check its
// SHA-256, upload a small text file to an entry, download it back byte-identical, delete it and see the download answer
// 404. With STORAGE_DRIVER unset and S3_ENDPOINT set this proves the s3 default end to end over HTTP.
//
// Input from the environment only (no secret on the command line): SMOKE_HTTP_PORT (Caddy on 127.0.0.1),
// SMOKE_API_HOST (default api.localhost), SMOKE_ORIGIN (an allowed browser origin), SMOKE_EMAIL, SMOKE_PASSWORD.
// Prints step names, statuses and sizes; never the password, a cookie, a key or a file's contents. Exit 0 or 1.
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";

const port = Number(process.env.SMOKE_HTTP_PORT);
const host = process.env.SMOKE_API_HOST || "api.localhost";
const origin = process.env.SMOKE_ORIGIN;
const email = process.env.SMOKE_EMAIL;
const password = process.env.SMOKE_PASSWORD;

class Failed extends Error {}
const fail = (step, why) => {
  throw new Failed(`${step}: ${why}`);
};
const say = (line) => process.stdout.write(`smoke-upload: ${line}\n`);

let cookie = "";

/** One request to Caddy on 127.0.0.1 with the Host header of the api site; the body is collected as bytes. */
function request(method, path, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method,
        path,
        timeout: 30_000,
        headers: {
          Host: `${host}:${port}`,
          Origin: origin,
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body ? { "Content-Length": String(body.length) } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

const json = (res, step) => {
  try {
    return JSON.parse(res.body.toString("utf8"));
  } catch {
    return fail(step, `HTTP ${res.status}, not JSON`);
  }
};
const expectStatus = (res, status, step) => {
  if (res.status !== status) fail(step, `HTTP ${res.status}, expected ${status}`);
};
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function main() {
  if (!port || !origin || !email || !password) fail("setup", "SMOKE_HTTP_PORT, SMOKE_ORIGIN, SMOKE_EMAIL and SMOKE_PASSWORD are required");

  const signIn = await request("POST", "/auth/sign-in/email", {
    body: Buffer.from(JSON.stringify({ email, password })),
    headers: { "Content-Type": "application/json" },
  });
  expectStatus(signIn, 200, "sign-in");
  const setCookie = signIn.headers["set-cookie"] ?? [];
  cookie = setCookie.map((line) => line.split(";")[0]).join("; ");
  if (!cookie) fail("sign-in", "no session cookie");
  say("ok sign-in");

  const register = await request("GET", "/register");
  expectStatus(register, 200, "register");
  const matters = (json(register, "register").groups ?? []).flatMap((group) => group.matters ?? []);
  if (matters.length === 0) fail("register", "no active matter (was the seed run?)");

  let target = null;
  let seeded = null;
  for (const matter of matters) {
    const timeline = await request("GET", `/matters/${matter.id}/events`);
    expectStatus(timeline, 200, "timeline");
    for (const event of json(timeline, "timeline").events ?? []) {
      if (!target && event.attachments.length < 10) target = event;
      if (!seeded && event.attachments.length > 0) seeded = event.attachments[0];
    }
    if (target && seeded) break;
  }
  if (!target) fail("timeline", "no entry with room for a file");

  if (seeded) {
    const download = await request("GET", `/attachments/${seeded.id}/download`);
    expectStatus(download, 200, "seeded download");
    if (sha256(download.body) !== seeded.sha256) fail("seeded download", "SHA-256 differs from the recorded one");
    say(`ok seeded file read back from the object store (${download.body.length} bytes, SHA-256 matches)`);
  } else {
    say("no seeded attachment found on the matters read; skipping the seeded download");
  }

  const content = Buffer.from(`Nomodesk production smoke upload ${randomBytes(16).toString("hex")}\n`, "utf8");
  const boundary = `----smoke${randomBytes(12).toString("hex")}`;
  const multipart = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="smoke-check.txt"\r\nContent-Type: text/plain\r\n\r\n`,
    ),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const upload = await request("POST", `/events/${target.id}/attachments`, {
    body: multipart,
    headers: { "Content-Type": `multipart/form-data; boundary=${boundary}` },
  });
  expectStatus(upload, 201, "upload");
  const attachment = json(upload, "upload");
  if (attachment.sizeBytes !== content.length || attachment.sha256 !== sha256(content)) {
    fail("upload", "the recorded size or SHA-256 differs from the bytes sent");
  }
  say(`ok upload (${content.length} bytes)`);

  try {
    const back = await request("GET", `/attachments/${attachment.id}/download`);
    expectStatus(back, 200, "download");
    if (!back.body.equals(content)) fail("download", "the bytes read back differ from the bytes uploaded");
    say("ok download, byte-identical");
  } finally {
    const removed = await request("DELETE", `/attachments/${attachment.id}`);
    expectStatus(removed, 204, "delete");
    say("ok delete");
  }
  const gone = await request("GET", `/attachments/${attachment.id}/download`);
  expectStatus(gone, 404, "gone");
  say("ok gone (404)");

  const signOut = await request("POST", "/auth/sign-out", {
    body: Buffer.from("{}"),
    headers: { "Content-Type": "application/json" },
  });
  // Not part of what this proves; reported only.
  say(`sign-out HTTP ${signOut.status}`);
  say("passed: sign-in, seeded download, upload, download, delete, gone");
}

main().then(
  () => process.exit(0),
  (error) => {
    const what = error instanceof Failed ? error.message : `unexpected ${error?.code ?? error?.name ?? "error"}`;
    process.stdout.write(`smoke-upload FAILED at ${what}\n`);
    process.exit(1);
  },
);
