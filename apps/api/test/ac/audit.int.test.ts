// Wave 1 acceptance tests of the audit log read side and retention (SPEC §7, §2.3): the rows are fixtures written with
// SQL; `GET /audit` is called through the API with fake sessions, the retention job through the job registry. Row
// ages are relative to the database's now(), never to FIXED_NOW.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asPeople, createTestApp, truncateAll, TEST_PERSON_HEADER, type TestApp } from "../helpers/index.js";
import { createOffice, MINUTE, sql, type Office } from "../helpers/ac/office.js";

let app: TestApp | null = null;
let office: Office;
beforeEach(async () => {
  await truncateAll();
  office = await createOffice({ logins: false });
});
afterEach(async () => {
  await app?.close();
  app = null;
});

const CLIENT_A = "11111111-1111-4111-8111-111111111111";
const CLIENT_B = "22222222-2222-4222-8222-222222222222";
const rowId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

interface AuditListBody {
  entries: Array<{ id: string; at: string; clientId: string | null }>;
  nextCursor: string | null;
}

describe("AC-AUDIT-8: the access log viewer", () => {
  it("AC-AUDIT-8: the admin gets the 100 newest of 120 rows of one client, newest first, with a cursor to the remaining 20; a non-admin gets 403", async () => {
    // 250 rows, 12 of every 25 for client A (120 in all); row n is n minutes older than row 0.
    const base = Date.now();
    const ids: string[] = [];
    const ats: Date[] = [];
    const clients: string[] = [];
    for (let n = 0; n < 250; n += 1) {
      ids.push(rowId(n));
      ats.push(new Date(base - n * MINUTE));
      clients.push(n % 25 < 12 ? CLIENT_A : CLIENT_B);
    }
    await sql(
      `insert into audit_log (id, practice_id, at, actor_person_id, action, entity_type, entity_id, client_id, ip, request_id)
       select t.id, $1, t.at, $2, 'read', 'client', t.client, t.client, '198.51.100.9', 'req-' || t.id
         from unnest($3::uuid[], $4::timestamptz[], $5::uuid[]) as t(id, at, client)`,
      [office.practiceId, office.np.id, ids, ats, clients],
    );
    const forA = ids.filter((_, n) => clients[n] === CLIENT_A);
    expect(forA).toHaveLength(120);

    app = await createTestApp({ sessionResolver: asPeople({ mt: office.mt, np: office.np }) });
    const asMt = { [TEST_PERSON_HEADER]: "mt" };
    const first = await app.inject({ method: "GET", url: `/audit?clientId=${CLIENT_A}`, headers: asMt });
    expect(first.statusCode).toBe(200);
    const page1 = first.json() as AuditListBody;
    expect(page1.entries.map((e) => e.id)).toEqual(forA.slice(0, 100));
    expect(page1.entries.every((e) => e.clientId === CLIENT_A)).toBe(true);
    expect(page1.nextCursor).not.toBeNull();

    const second = await app.inject({
      method: "GET",
      url: `/audit?clientId=${CLIENT_A}&cursor=${encodeURIComponent(page1.nextCursor as string)}`,
      headers: asMt,
    });
    expect(second.statusCode).toBe(200);
    const page2 = second.json() as AuditListBody;
    expect(page2.entries.map((e) => e.id)).toEqual(forA.slice(100));
    expect(page2.nextCursor).toBeNull();

    const denied = await app.inject({
      method: "GET",
      url: `/audit?clientId=${CLIENT_A}`,
      headers: { [TEST_PERSON_HEADER]: "np" },
    });
    expect(denied.statusCode).toBe(403);
  });
});

describe("AC-AUDIT-9: retention job", () => {
  it("AC-AUDIT-9: the audit.retention handler deletes rows older than 24 months by the database clock and keeps younger ones, without a trigger error", async () => {
    const insert = async (interval: string, n: number) => {
      const rows = await sql<{ id: string }>(
        `insert into audit_log (id, practice_id, at, action, entity_type) values ($1, $2, now() - $3::interval, 'read', 'client') returning id`,
        [rowId(n), office.practiceId, interval],
      );
      return (rows[0] as { id: string }).id;
    };
    const old = [await insert("25 months", 1), await insert("25 months 3 days", 2)];
    const recent = [await insert("23 months", 3), await insert("23 months 27 days", 4)];

    app = await createTestApp();
    await app.ready();
    const job = app.jobs.list().find((j) => j.name === "audit.retention");
    expect(job, "the audit module registers the audit.retention job").toBeDefined();
    await job?.handler();

    const left = (await sql<{ id: string }>(`select id from audit_log order by id`)).map((r) => r.id);
    expect(left.filter((id) => old.includes(id))).toEqual([]);
    expect(left.sort()).toEqual([...recent].sort());
  });
});
