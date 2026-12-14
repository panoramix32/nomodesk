// Wave 1 acceptance tests of the demo seed (SPEC §9). The seed runs through its entry point `runSeed` (in-process) and
// through the operator command `src/seed.ts` (child process, for the exit codes); the rows are read back with SQL.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asPerson, createTestApp, truncateAll, type TestApp } from "../helpers/index.js";
import { cliEnv, runCli, tableCounts } from "../helpers/ac/cli.js";
import { signIn } from "../helpers/ac/http.js";
import { count, personByName, NAMES, REFERENCE_DAY, REFERENCE_NOW, SEED_PASSWORD, seedDemo, sql } from "../helpers/ac/office.js";

let app: TestApp | null = null;
beforeEach(async () => {
  await truncateAll();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

const seedCommand = (env: Record<string, string>, args: string[] = []) => runCli("src/seed.ts", args, env);

describe("AC-SEED-1: the seeded content", () => {
  it("AC-SEED-1: an empty migrated database holds the counts of the prototype after the seed runs", async () => {
    await seedDemo();
    const counts = {
      practices: await count("practices"),
      users: await count("people", "kind = 'user'"),
      admins: await count("people", "kind = 'user' and is_admin"),
      externals: await count("people", "kind = 'external'"),
      categories: await count("categories"),
      templates: await count("templates"),
      templateSteps: await count("template_steps"),
      clients: await count("clients"),
      matters: await count("matters"),
      activeMatters: await count("matters", "status = 'active'"),
      archivedMatters: await count("matters", "status = 'archived'"),
      events: await count("events"),
      steps: await count("actions"),
      openSteps: await count("actions", "status = 'open'"),
      doneSteps: await count("actions", "status = 'done'"),
      eventLinks: await count("event_links"),
    };
    expect(counts).toEqual({
      practices: 1,
      users: 6,
      admins: 1,
      externals: 5,
      categories: 13,
      templates: 9,
      templateSteps: 39,
      clients: 11,
      matters: 18,
      activeMatters: 13,
      archivedMatters: 5,
      events: 37,
      steps: 33,
      openSteps: 30,
      doneSteps: 3,
      eventLinks: 16,
    });
  });
});

describe("AC-SEED-2: relative dates", () => {
  it("AC-SEED-2: on the day of seeding Σήμερα holds 2 overdue, 6 for today and 11 for the next four days, on two different days", async () => {
    const days = [
      { today: REFERENCE_DAY, now: REFERENCE_NOW },
      { today: "2027-02-03", now: "2027-02-03T09:00:00+02:00" },
    ];
    const seen: Array<{ today: string; overdue: number; due: number; upcoming: number }> = [];
    for (const day of days) {
      await truncateAll();
      await seedDemo({ today: day.today });
      const maria = await personByName(NAMES.mt);
      app = await createTestApp({ config: { FIXED_NOW: day.now }, sessionResolver: asPerson(maria) });
      const res = await app.inject({ method: "GET", url: "/today" });
      expect(res.statusCode, `GET /today on ${day.today}`).toBe(200);
      const body = res.json() as { date: string; overdue: unknown[]; today: unknown[]; upcoming: unknown[] };
      seen.push({ today: body.date, overdue: body.overdue.length, due: body.today.length, upcoming: body.upcoming.length });
      await app.close();
      app = null;
    }
    expect(seen).toEqual([
      { today: REFERENCE_DAY, overdue: 2, due: 6, upcoming: 11 },
      { today: "2027-02-03", overdue: 2, due: 6, upcoming: 11 },
    ]);
  });
});

describe("AC-SEED-3: running the seed twice", () => {
  it("AC-SEED-3: a second run without --reset exits non-zero and every row count is unchanged", async () => {
    const env = cliEnv({ SEED_USER_PASSWORD: SEED_PASSWORD, DEMO_MODE: "true" });
    const first = await seedCommand(env);
    expect(first.exitCode, "the first run seeds an empty database").toBe(0);
    const before = await tableCounts();
    expect(before.clients).toBe(11);

    const second = await seedCommand(env);
    expect(second.exitCode).not.toBeNull();
    expect(second.exitCode).not.toBe(0);
    expect(await tableCounts()).toEqual(before);
  });
});

describe("AC-SEED-4: reset is for the demo only", () => {
  it("AC-SEED-4: --reset with DEMO_MODE=false exits non-zero and deletes nothing", async () => {
    const first = await seedCommand(cliEnv({ SEED_USER_PASSWORD: SEED_PASSWORD, DEMO_MODE: "true" }));
    expect(first.exitCode, "the first run seeds an empty database").toBe(0);
    const before = await tableCounts();
    expect(before.clients).toBe(11);

    const reset = await seedCommand(cliEnv({ SEED_USER_PASSWORD: SEED_PASSWORD, DEMO_MODE: "false" }), ["--reset"]);
    expect(reset.exitCode).not.toBeNull();
    expect(reset.exitCode).not.toBe(0);
    expect(await tableCounts()).toEqual(before);
  });
});

describe("AC-SEED-5: the seed password", () => {
  it("AC-SEED-5: a password that is unset or of 11 characters stops the seed before it writes; 12 characters let every seeded user sign in", async () => {
    const twelve = "twelve-chars"; // 12 characters
    const eleven = "eleven-char"; // 11 characters
    expect([twelve.length, eleven.length]).toEqual([12, 11]);
    const cases = [
      { label: "12 characters", password: twelve as string | undefined, ok: true },
      { label: "unset", password: undefined, ok: false },
      { label: "11 characters", password: eleven as string | undefined, ok: false },
    ];
    for (const c of cases) {
      await truncateAll();
      const result = await seedCommand(cliEnv({ SEED_USER_PASSWORD: c.password, DEMO_MODE: "true" }));
      if (c.ok) {
        expect(result.exitCode, `seed with ${c.label}`).toBe(0);
        const users = await sql<{ email: string }>(`select email from people where kind = 'user' and email is not null`);
        expect(users).toHaveLength(6);
        app = await createTestApp();
        for (const user of users) {
          const signed = await signIn(app, user.email, twelve);
          expect(signed.res.statusCode, `sign-in of ${user.email}`).toBe(200);
        }
        await app.close();
        app = null;
      } else {
        expect(result.exitCode, `seed with ${c.label}`).not.toBe(0);
        const counts = await tableCounts();
        expect(Object.values(counts).reduce((a, b) => a + b, 0), `rows written with ${c.label}`).toBe(0);
      }
    }
  });
});
