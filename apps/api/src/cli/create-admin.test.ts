// Builder unit tests of `create-admin` without a database: the command line, the audit row, the failure wording and
// the paths of runCreateAdmin that end before any password is read.
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { ConfigError } from "../config/env.js";
import { parseCreateAdminArgs, USAGE_MESSAGES, type UsageReason } from "./create-admin-args.js";
import { describeFailure, EXIT, runCreateAdmin, type CreateAdminIo } from "./create-admin-run.js";
import { AUDIT_SOURCE, firstAdminAuditRow, isEmpty } from "./first-admin.js";

const BASE = ["--practice", "Γραφείο Δοκιμής", "--name", "Άννα Δοκιμή", "--email", "anna@test.example"];
const FAKE_PASSWORD = "fake-test-password-1";

function reason(argv: string[]): UsageReason | "ok" {
  const parsed = parseCreateAdminArgs(argv);
  return parsed.ok ? "ok" : parsed.reason;
}

class Sink {
  text = "";
  write(chunk: string): boolean {
    this.text += chunk;
    return true;
  }
}

function io(env: NodeJS.ProcessEnv, stdin = ""): { io: CreateAdminIo; out: Sink; err: Sink; opened: number[] } {
  const out = new Sink();
  const err = new Sink();
  const opened: number[] = [];
  return {
    io: {
      stdin: Readable.from([stdin]),
      stdout: out,
      stderr: err,
      env,
      openFd: (fd) => {
        opened.push(fd);
        return Readable.from([stdin]);
      },
    },
    out,
    err,
    opened,
  };
}

describe("create-admin command line", () => {
  it("accepts the three options, with or without =, and an optional descriptor of 3 or more", () => {
    expect(parseCreateAdminArgs(BASE)).toEqual({
      ok: true,
      practiceName: "Γραφείο Δοκιμής",
      fullName: "Άννα Δοκιμή",
      email: "anna@test.example",
      passwordFd: null,
    });
    expect(parseCreateAdminArgs(["--email=anna@test.example", "--name=  Άννα  ", "--practice=Γ", "--password-fd=7"])).toEqual({
      ok: true,
      practiceName: "Γ",
      fullName: "Άννα",
      email: "anna@test.example",
      passwordFd: 7,
    });
  });

  it("refuses a password given as an argument in every spelling, wherever it stands", () => {
    expect(reason([...BASE, "--password", FAKE_PASSWORD])).toBe("password-argument");
    expect(reason([...BASE, `--password=${FAKE_PASSWORD}`])).toBe("password-argument");
    expect(reason(["--password", FAKE_PASSWORD, ...BASE])).toBe("password-argument");
    expect(reason(["--bogus", ...BASE, "--password"])).toBe("password-argument");
  });

  it("refuses positional values, unknown and short options, missing values, duplicates and missing options", () => {
    expect(reason([...BASE, FAKE_PASSWORD])).toBe("positional");
    expect(reason([...BASE, "--", "x"])).toBe("positional");
    expect(reason([...BASE, "--passwd", "x"])).toBe("unknown-option");
    expect(reason([...BASE, "-p"])).toBe("unknown-option");
    expect(reason(["--practice", "Γ", "--name", "--email", "a@test.example"])).toBe("missing-value");
    expect(reason([...BASE, "--email"])).toBe("missing-value");
    expect(reason([...BASE, "--email", "b@test.example"])).toBe("duplicate");
    expect(reason(BASE.slice(0, 4))).toBe("missing-option");
    expect(reason([])).toBe("missing-option");
  });

  it("refuses a descriptor below 3 or not a number", () => {
    for (const fd of ["0", "1", "2", "-3", "3.5", "x", ""]) expect(reason([...BASE, `--password-fd=${fd}`]), fd).toBe("bad-fd");
    expect(reason([...BASE, "--password-fd", "3"])).toBe("ok");
  });

  it("validates the values with the shared rules", () => {
    expect(reason(["--practice", "   ", "--name", "Ά", "--email", "a@test.example"])).toBe("invalid-practice");
    expect(reason(["--practice", "x".repeat(201), "--name", "Ά", "--email", "a@test.example"])).toBe("invalid-practice");
    expect(reason(["--practice", "x".repeat(200), "--name", "Ά", "--email", "a@test.example"])).toBe("ok");
    expect(reason(["--practice", "Γ\u0007", "--name", "Ά", "--email", "a@test.example"])).toBe("invalid-practice");
    expect(reason(["--practice", "Γ", "--name", "Ά\nΒ", "--email", "a@test.example"])).toBe("invalid-name");
    expect(reason(["--practice", "Γ", "--name", "x".repeat(201), "--email", "a@test.example"])).toBe("invalid-name");
    expect(reason(["--practice", "Γ", "--name", "Ά", "--email", "not-an-address"])).toBe("invalid-email");
  });

  it("no usage message repeats a value of the command line", () => {
    for (const message of Object.values(USAGE_MESSAGES)) {
      expect(message).toMatch(/[Α-Ωα-ωά-ώ]/);
      expect(message).not.toContain(FAKE_PASSWORD);
    }
  });
});

describe("create-admin audit row and failure wording", () => {
  it("the audit row is create on person without actor, IP or request id, and meta holds field names and the source", () => {
    const practiceId = "11111111-1111-4111-8111-111111111111";
    const personId = "22222222-2222-4222-8222-222222222222";
    const row = firstAdminAuditRow(practiceId, personId);
    expect(row).toMatchObject({
      practiceId,
      actorPersonId: null,
      action: "create",
      entityType: "person",
      entityId: personId,
      ip: null,
      requestId: null,
      clientId: null,
      matterId: null,
    });
    expect(row.meta).toEqual({ fields: ["fullName", "email", "isAdmin"], source: AUDIT_SOURCE });
  });

  it("an invalid id fails the audit row instead of writing it", () => {
    expect(() => firstAdminAuditRow("not-a-uuid", "22222222-2222-4222-8222-222222222222")).toThrow(/practiceId/);
  });

  it("isEmpty is true only with no practice and no person", () => {
    expect(isEmpty({ practices: 0, people: 0 })).toBe(true);
    expect(isEmpty({ practices: 1, people: 0 })).toBe(false);
    expect(isEmpty({ practices: 0, people: 1 })).toBe(false);
  });

  it("describes a failure by variable names, class and plain code, never by a message", () => {
    const config = new ConfigError([{ variable: "AUTH_SECRET", message: "value fake-secret-value is too short" }]);
    expect(describeFailure(config)).toContain("AUTH_SECRET");
    expect(describeFailure(config)).not.toContain("fake-secret-value");
    const pgLike = Object.assign(new Error("password authentication failed for user fake"), { code: "28P01" });
    expect(describeFailure(pgLike)).toBe("Error (28P01)");
    const wrapped = new Error("query failed: insert … values (fake)", { cause: { code: "ECONNREFUSED" } });
    expect(describeFailure(wrapped)).toBe("Error (ECONNREFUSED)");
    expect(describeFailure(Object.assign(new Error("x"), { code: "postgres://u:fake@h/db" }))).toBe("Error");
    expect(describeFailure("oops")).toBe("άγνωστο σφάλμα");
  });
});

describe("create-admin run before the password", () => {
  it("a usage error exits 64 and reads nothing", async () => {
    const run = io({}, `${FAKE_PASSWORD}\n`);
    expect(await runCreateAdmin([...BASE, "--password", FAKE_PASSWORD, "--password-fd", "3"], run.io)).toBe(EXIT.usage);
    expect(run.opened).toEqual([]);
    expect(run.out.text).toBe("");
    expect(run.err.text).toContain(USAGE_MESSAGES["password-argument"]);
    expect(run.err.text).not.toContain(FAKE_PASSWORD);
  });

  it("a configuration error exits 1 and names variables, never values", async () => {
    const run = io({ NODE_ENV: "production", AUTH_SECRET: "fake-short", DATABASE_URL: "postgres://app:fake-db-pw@127.0.0.1:1/x" });
    expect(await runCreateAdmin(BASE, run.io)).toBe(EXIT.refused);
    expect(run.err.text).toMatch(/μεταβλητών [A-Z_]+/);
    expect(run.err.text).not.toContain("fake-short");
    expect(run.err.text).not.toContain("fake-db-pw");
    expect(run.err.text).not.toMatch(/\n\s+at /);
  });

  it("an unreachable database exits 1 without the connection string and before the password is read", async () => {
    const url = "postgres://app:fake-db-pw@127.0.0.1:1/unit_tests_never_connect";
    const run = io({ NODE_ENV: "test", AUTH_SECRET: "fake-test-secret-for-boot-checks-0123456789", DATABASE_URL: url }, `${FAKE_PASSWORD}\n`);
    expect(await runCreateAdmin([...BASE, "--password-fd", "3"], run.io)).toBe(EXIT.refused);
    expect(run.opened, "no password is read before the database answered").toEqual([]);
    expect(run.err.text).toContain("create-admin απέτυχε");
    expect(run.err.text).not.toContain("fake-db-pw");
    expect(run.err.text).not.toContain(url);
    expect(run.err.text).not.toMatch(/\n\s+at /);
  });
});
