// Wave 4 acceptance tests of the first-administrator command (SPEC §6, §7, ADR-34): `create-admin` makes the practice, a
// login with a password, the person who is its first administrator and one audit row on an empty database, and refuses
// (exit code 3, no change) on any database that holds a practice or a person. The command runs in a child process, as the
// container runs it: the password arrives on standard input or on a file descriptor, never on the command line. The
// entry point is reached by its path, so while it is missing a test fails on the exit code it asserts.
import { afterEach, describe, expect, it } from "vitest";
import type { MeResponse } from "@nomodesk/shared";
import { createTestApp, truncateAll, type TestApp } from "../helpers/index.js";
import { cliEnv, runCli, tableCounts, type CliResult } from "../helpers/ac/cli.js";
import { signIn, WEB_ORIGIN, withCookie } from "../helpers/ac/http.js";
import { count, seedDemo, sql } from "../helpers/ac/office.js";
import { body } from "../helpers/ac/wave2.js";
import { runCliWithFd3 } from "../helpers/ac/wave4.js";

const SCRIPT = "src/cli/create-admin.ts";
const PRACTICE = "Δικηγορικό Γραφείο Ρήγα";
const NAME = "Άννα Ρήγα";
const EMAIL = "anna@riga.example";
const ARGS = ["--practice", PRACTICE, "--name", NAME, "--email", EMAIL];
const PASSWORD = "test-pw-14chrs";
const OTHER_PASSWORD = "another-test-pw-15";

const apps: TestApp[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

const env = () => cliEnv({ DEMO_MODE: "false" });
const run = (args: string[], stdin: string) => runCli(SCRIPT, args, env(), stdin);

async function appForSignIn(): Promise<TestApp> {
  const app = await createTestApp({ config: { CORS_ORIGINS: [WEB_ORIGIN] } as never });
  apps.push(app);
  return app;
}

const signsIn = async (email: string, password: string): Promise<number> => (await signIn(await appForSignIn(), email, password)).res.statusCode;

/** A refusal speaks Greek, shows no stack trace and never the password. */
function expectCleanRefusal(result: CliResult, password: string, name: string): void {
  expect(result.output, `${name}: a message in Greek`).toMatch(/[Α-Ωα-ωά-ώ]/);
  expect(result.output, `${name}: no stack trace`).not.toMatch(/\n\s+at /);
  expect(result.output, `${name}: not the password`).not.toContain(password);
}

describe("AC-OPS-8: the first administrator", () => {
  it("AC-OPS-8: on an empty database create-admin with a password of 14 characters on standard input exits 0, leaves 1 practice and 1 active admin with a login who signs in, writes one audit row without an actor and prints the password nowhere", async () => {
    await truncateAll();
    expect(await count("practices"), "no practice before").toBe(0);
    expect(await count("people"), "no person before").toBe(0);

    const result = await run(ARGS, `${PASSWORD}\n`);
    expect(result.exitCode, "create-admin exits with 0").toBe(0);
    expect(result.output, "the password is in neither output stream").not.toContain(PASSWORD);

    const practices = await sql<{ id: string; name: string; timezone: string }>(`select id, name, timezone from practices`);
    expect(practices, "one practice with that name and the time zone Europe/Athens").toEqual([
      { id: practices[0]?.id, name: PRACTICE, timezone: "Europe/Athens" },
    ]);
    const people = await sql<{ id: string; kind: string; active: boolean; is_admin: boolean; auth_user_id: string | null; practice_id: string; full_name: string }>(
      `select id, kind, active, is_admin, auth_user_id, practice_id, full_name from people`,
    );
    expect(people, "one person").toHaveLength(1);
    const person = people[0] as (typeof people)[number];
    expect(person).toMatchObject({ kind: "user", active: true, is_admin: true, practice_id: practices[0]?.id, full_name: NAME });
    expect(person.auth_user_id, "with a login").not.toBeNull();
    expect(await count("auth_account", "user_id = $1 and provider_id = 'credential' and password is not null", [person.auth_user_id]), "whose password is stored").toBe(1);

    const audit = await sql<{ action: string; entity_type: string; entity_id: string | null; actor_person_id: string | null; meta: Record<string, unknown> }>(
      `select action, entity_type, entity_id, actor_person_id, meta from audit_log`,
    );
    expect(audit, "one audit row").toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "create", entity_type: "person", entity_id: person.id, actor_person_id: null });
    const meta = audit[0]?.meta ?? {};
    expect(meta.source, "the source").toBe("create-admin");
    expect(Object.keys(meta).sort(), "field names and the source only").toEqual(["fields", "source"]);
    expect(JSON.stringify(meta), "no value of the person in the row").not.toMatch(new RegExp(`${EMAIL}|${NAME}|${PASSWORD}`));

    const app = await appForSignIn();
    const signed = await signIn(app, EMAIL, PASSWORD);
    expect(signed.res.statusCode, "she signs in with that address and password").toBe(200);
    const me = await withCookie(app, signed.header, "GET", "/me");
    expect(me.statusCode).toBe(200);
    expect(body<MeResponse>(me)).toMatchObject({ practice: { name: PRACTICE }, person: { fullName: NAME, isAdmin: true } });
  });
});

describe("AC-OPS-9: what create-admin refuses", () => {
  it("AC-OPS-9: it exits 3 and changes nothing where an admin exists or the demo data is seeded, exits 1 for 11 characters and 64 for --password with nothing created, takes the password on file descriptor 3, and of two runs at once exactly one exits 0 and the other 3", async () => {
    // A database on which it has already succeeded.
    await truncateAll();
    const first = await run(ARGS, `${PASSWORD}\n`);
    expect(first.exitCode, "the first run creates the administrator").toBe(0);
    const afterFirst = await tableCounts();
    const second = await run(
      ["--practice", "Άλλο Γραφείο", "--name", "Άλλος Διαχειριστής", "--email", "other@riga.example"],
      `${OTHER_PASSWORD}\n`,
    );
    expect(second.exitCode, "a second run on that database").toBe(3);
    expectCleanRefusal(second, OTHER_PASSWORD, "second run");
    expect(await tableCounts(), "no row changed").toEqual(afterFirst);
    expect(await signsIn(EMAIL, PASSWORD), "the first administrator's password still signs in").toBe(200);
    expect(await signsIn("other@riga.example", OTHER_PASSWORD), "the other address never got a login").toBeGreaterThanOrEqual(400);

    // The seeded demo database.
    await truncateAll();
    await seedDemo();
    const seeded = await tableCounts();
    const onDemo = await run(ARGS, `${PASSWORD}\n`);
    expect(onDemo.exitCode, "valid values on the seeded demo database").toBe(3);
    expect(await tableCounts(), "the demo data is untouched").toEqual(seeded);

    // An empty database: a password of 11 characters, then --password.
    await truncateAll();
    const short = await run(ARGS, "eleven-char\n");
    expect(short.exitCode, "a password of 11 characters").toBe(1);
    expectCleanRefusal(short, "eleven-char", "11 characters");
    expect([await count("practices"), await count("people")], "0 practices and 0 persons").toEqual([0, 0]);

    const onCommandLine = await run([...ARGS, "--password", PASSWORD], "");
    expect(onCommandLine.exitCode, "--password on the command line").toBe(64);
    expectCleanRefusal(onCommandLine, PASSWORD, "--password");
    expect([await count("practices"), await count("people")], "0 practices and 0 persons").toEqual([0, 0]);

    // The password on file descriptor 3.
    const viaFd = await runCliWithFd3(SCRIPT, [...ARGS, "--password-fd", "3"], env(), `${PASSWORD}\n`);
    expect(viaFd.exitCode, "--password-fd 3").toBe(0);
    expect(await signsIn(EMAIL, PASSWORD), "the administrator made through the descriptor signs in").toBe(200);

    // Two runs at the same moment.
    await truncateAll();
    const [one, two] = await Promise.all([run(ARGS, `${PASSWORD}\n`), run(ARGS, `${PASSWORD}\n`)]);
    expect([one.exitCode, two.exitCode].sort(), "exactly one run exits 0 and the other 3").toEqual([0, 3]);
    expect([await count("practices"), await count("people")], "1 practice and 1 person").toEqual([1, 1]);
  }, 240_000);
});
