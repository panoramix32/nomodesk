// Upload slots against real sockets: clients that go away while queued or while sending, bodies that stall, and waiters
// that are never admitted. The app listens on a free port and the uploads are written by hand with net.connect, so a
// socket can be destroyed or left silent half-way through its body. Self-contained (src/ cannot import test/).
import net from "node:net";
import { Readable } from "node:stream";
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditRecorder } from "../../lib/audit.js";
import type { AuthContext } from "../../lib/types.js";
import { placeholderPdf } from "../../seed/fixtures/placeholder-files.js";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
afterAll(async () => {
  await pool.end();
});

async function one(text: string, params: unknown[] = []): Promise<string> {
  const { rows } = await pool.query(text, params);
  return (rows[0] as { id: string }).id;
}

const silentAudit: AuditRecorder = { record: async () => {} };

class Store {
  objects = new Map<string, Buffer>();
  async put(key: string, body: Buffer): Promise<void> {
    this.objects.set(key, Buffer.from(body));
  }
  async get(key: string): Promise<Readable> {
    return Readable.from([this.objects.get(key) ?? Buffer.alloc(0)]);
  }
  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }
  async status(): Promise<"ok"> {
    return "ok";
  }
}

const HEADER = "x-test-person";
const BOUNDARY = "----uploadSocketsTest";

interface World {
  practiceId: string;
  mt: string;
  event: string;
  otherEvent: string;
}

async function buildWorld(): Promise<World> {
  await pool.query(`truncate table practices restart identity cascade`);
  const practiceId = await one(`insert into practices (name) values ('Γραφείο Α') returning id`);
  const mt = await one(
    `insert into people (practice_id, kind, full_name, initials, email, default_rate_cents, is_admin)
     values ($1, 'user', 'Μαρία Θεοδωρίδου', 'ΜΘ', 'mt@office.example.test', 10000, true) returning id`,
    [practiceId],
  );
  const category = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [practiceId]);
  const client = await one(
    `insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Πελάτης ΑΕ', 'legal', 'πελατης αε', $2) returning id`,
    [practiceId, mt],
  );
  const matter = await one(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, created_by)
     values ($1, $2, 'Φ-2026/001', 2026, 1, $3, 'Φάκελος', 'φακελος', 'active', $4, '2026-10-01', $4) returning id`,
    [practiceId, client, category, mt],
  );
  const event = () =>
    one(
      `insert into events (practice_id, matter_id, occurred_on, minutes, kind, note, author_person_id, billable, rate_cents, source, created_by)
       values ($1, $2, '2026-12-14', 0, 'note', 'σημείωση', $3, true, 0, 'composer', $3) returning id`,
      [practiceId, matter, mt],
    );
  return { practiceId, mt, event: await event(), otherEvent: await event() };
}

let app: FastifyInstance | null = null;
let world: World;
let port = 0;
const sockets: net.Socket[] = [];

async function start(): Promise<FastifyInstance> {
  const people: Record<string, AuthContext> = {
    mt: { personId: world.mt, practiceId: world.practiceId, isAdmin: true, authUserId: "auth-mt" },
  };
  app = await buildApp({
    audit: silentAudit,
    storage: new Store(),
    config: { LOG_LEVEL: "silent", STORAGE_DRIVER: "fs", STORAGE_FS_DIR: "/nonexistent-never-used" },
    sessionResolver: async (request: FastifyRequest) => {
      const name = request.headers[HEADER];
      return typeof name === "string" ? (people[name] ?? null) : null;
    },
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  port = (app.server.address() as net.AddressInfo).port;
  return app;
}

function multipartBody(bytes: Buffer): Buffer {
  return Buffer.concat([
    Buffer.from(
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="αρχείο.pdf"\r\nContent-Type: application/pdf\r\n\r\n`,
      "utf8",
    ),
    bytes,
    Buffer.from(`\r\n--${BOUNDARY}--\r\n`),
  ]);
}

/** An upload written by hand that sends its headers and the first half of its body, then stays silent. */
function halfUpload(eventId: string): { socket: net.Socket; closed: Promise<void> } {
  const body = multipartBody(placeholderPdf());
  const socket = net.connect(port, "127.0.0.1");
  sockets.push(socket);
  socket.on("error", () => {});
  socket.on("data", () => {});
  const closed = new Promise<void>((resolve) => socket.once("close", () => resolve()));
  socket.write(
    `POST /events/${eventId}/attachments HTTP/1.1\r\nHost: 127.0.0.1\r\n${HEADER}: mt\r\n` +
      `Content-Type: multipart/form-data; boundary=${BOUNDARY}\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n`,
  );
  socket.write(body.subarray(0, Math.floor(body.length / 2)));
  return { socket, closed };
}

/** A complete upload through inject. */
function upload(eventId: string) {
  const body = multipartBody(placeholderPdf());
  return app!.inject({
    method: "POST",
    url: `/events/${eventId}/attachments`,
    headers: { [HEADER]: "mt", "content-type": `multipart/form-data; boundary=${BOUNDARY}` },
    payload: body,
  });
}

/** Polls `condition` every 10 ms until it holds; fails with `what` after `ms`. */
async function waitFor(what: string, condition: () => boolean, ms = 5_000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Fails with `what` when `promise` has not settled within `ms`. */
async function within<T>(what: string, promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} did not settle within ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

const stats = () => app!.uploadGate.stats(world.practiceId);

beforeEach(async () => {
  world = await buildWorld();
});
afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.destroy();
  await app?.close();
  app = null;
});

describe("upload slots and clients that go away", () => {
  it("frees every slot when ten uploads are dropped at once, five times over, and the next upload succeeds", async () => {
    await start();
    for (let cycle = 0; cycle < 5; cycle += 1) {
      const started = Array.from({ length: 10 }, () => halfUpload(world.event));
      await waitFor(`cycle ${cycle}: four reading and six waiting`, () => stats().active === 4 && stats().waiting === 6);
      for (const { socket } of started) socket.destroy();
      await waitFor(`cycle ${cycle}: every slot back`, () => stats().active === 0 && stats().waiting === 0, 3_000);
      const next = await within(`cycle ${cycle}: the next upload`, upload(world.otherEvent), 3_000);
      expect(next.statusCode, `cycle ${cycle}`).toBe(201);
    }
    // Nothing is held and nothing had to be taken back by the lease. A waiter whose socket closed in the same instant as
    // the reading ones can be handed a slot before its close event arrives; it gives it back at once, so the admissions
    // lie between 25 (four per cycle plus the five complete uploads) and 55 (every queued upload too).
    const after = stats();
    expect(after).toMatchObject({ active: 0, waiting: 0, expired: 0 });
    expect(after.admitted).toBeGreaterThanOrEqual(25);
    expect(after.admitted).toBeLessThanOrEqual(55);
  });

  it("drops bodies that stall past the idle deadline and admits the next upload", async () => {
    await start();
    app!.uploadGate.configure({ bodyIdleMs: 400 });
    const stalled = Array.from({ length: 4 }, () => halfUpload(world.event));
    await waitFor("four stalled uploads reading", () => stats().active === 4);
    const next = await within("the fifth upload", upload(world.otherEvent), 5_000);
    expect(next.statusCode).toBe(201);
    await within("the stalled connections to be closed by the server", Promise.all(stalled.map((s) => s.closed)), 2_000);
    await waitFor("every slot back", () => stats().active === 0 && stats().waiting === 0);
  });

  it("never gives a slot to a queued upload whose client went away", async () => {
    await start();
    app!.uploadGate.configure({ active: 1, waiting: 4 });
    const holder = halfUpload(world.event);
    await waitFor("one upload reading", () => stats().active === 1);
    const queued = halfUpload(world.event);
    await waitFor("one upload waiting", () => stats().waiting === 1);
    queued.socket.destroy();
    await waitFor("the waiter to leave the queue", () => stats().waiting === 0, 2_000);
    expect(stats()).toMatchObject({ active: 1, admitted: 1 });
    holder.socket.destroy();
    await waitFor("the slot back", () => stats().active === 0, 2_000);
    expect(stats()).toEqual({ active: 0, waiting: 0, admitted: 1, expired: 0 });
  });

  it("answers 429 with Retry-After to an upload that waits past the queue deadline", async () => {
    await start();
    app!.uploadGate.configure({ active: 1, waiting: 4, queueWaitMs: 300 });
    const holder = halfUpload(world.event);
    await waitFor("one upload reading", () => stats().active === 1);
    const refused = await within("the waiting upload", upload(world.otherEvent), 3_000);
    expect(refused.statusCode).toBe(429);
    expect(refused.json().code).toBe("rate-limited");
    expect(refused.headers["retry-after"]).toBe("5");
    expect(stats()).toMatchObject({ active: 1, waiting: 0 });
    holder.socket.destroy();
    await waitFor("the slot back", () => stats().active === 0, 2_000);
  });
});
