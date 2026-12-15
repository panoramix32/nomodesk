// The allow-listed error form, one test per shape of thrown value: drizzle's query error around a pg error, a bare pg
// error with `detail`, an AggregateError, a cause chain deeper than the limit, a plain Error, a thrown string, a cycle.
import { DrizzleQueryError } from "drizzle-orm";
import pg from "pg";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError } from "./problem.js";
import { isSafeError, SAFE_ERROR_MAX_DEPTH, safeError, safeErrorWithWithheld, type SafeError } from "./safe-error.js";

const VALUE = "MARKER-ΑΛΦΑ client@example.test";

function pgError(message: string, fields: Partial<pg.DatabaseError>): pg.DatabaseError {
  const err = new pg.DatabaseError(message, message.length, "error");
  Object.assign(err, { severity: "ERROR", schema: "public", file: "nbtinsert.c", line: "666", ...fields });
  return err;
}

function uniqueViolation(): pg.DatabaseError {
  return pgError('duplicate key value violates unique constraint "auth_user_email_unique"', {
    code: "23505",
    detail: `Key (email)=(${VALUE}) already exists.`,
    table: "auth_user",
    constraint: "auth_user_email_unique",
    routine: "_bt_check_unique",
    where: `SQL statement "insert … ${VALUE}"`,
    hint: VALUE,
    internalQuery: `select ${VALUE}`,
  });
}

function text(value: unknown): string {
  return JSON.stringify(value);
}

describe("safeError: database errors", () => {
  it("reduces a DrizzleQueryError around a pg error to classes, SQLSTATE, object names and frames", () => {
    const err = new DrizzleQueryError("insert into auth_user (email) values ($1)", [VALUE, "MARKER NOTE"], uniqueViolation());
    const safe = safeError(err);

    expect(text(safe)).not.toMatch(/MARKER|client@example|insert into|already exists|Failed query|params/);
    expect(safe).not.toHaveProperty("message");
    expect(safe).not.toHaveProperty("query");
    expect(safe).not.toHaveProperty("params");
    expect(safe.type).toBe("DrizzleQueryError");
    expect(safe.stack).toMatch(/^DrizzleQueryError\n\s+at /);
    expect(safe.cause).toMatchObject({
      type: "DatabaseError",
      code: "23505",
      constraint: "auth_user_email_unique",
      table: "auth_user",
      schema: "public",
      severity: "ERROR",
      routine: "_bt_check_unique",
    });
    for (const member of ["detail", "where", "hint", "internalQuery", "message", "file", "line"]) {
      expect(safe.cause).not.toHaveProperty(member);
    }
  });

  it("drops the message and detail of a bare pg error, keeping its code and names", () => {
    const err = pgError(`invalid input syntax for type uuid: "${VALUE}"`, { code: "22P02", detail: VALUE, routine: "string_to_uuid" });
    const { safe, withheld } = safeErrorWithWithheld(err);
    expect(text(safe)).not.toContain("MARKER");
    expect(safe).toMatchObject({ type: "DatabaseError", code: "22P02", routine: "string_to_uuid" });
    expect(safe).not.toHaveProperty("message");
    expect(withheld).toContain(`invalid input syntax for type uuid: "${VALUE}"`);
  });

  it("drops the message of a plain Error that copies a database message", () => {
    const safe = safeError(new Error(`Failed query: select 1\nparams: ${VALUE}`));
    expect(safe.type).toBe("Error");
    expect(safe).not.toHaveProperty("message");
    expect(text(safe)).not.toContain("MARKER");
  });
});

describe("safeError: other shapes", () => {
  it("keeps the message, code and syscall of a plain Error and of a Node system error", () => {
    const refused = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), { code: "ECONNREFUSED", syscall: "connect" });
    expect(safeError(refused)).toMatchObject({
      type: "Error",
      message: "connect ECONNREFUSED 127.0.0.1:5432",
      code: "ECONNREFUSED",
      syscall: "connect",
    });
    // Node builds its system errors on a hidden prototype whose constructor is Error.
    const hidden = Object.create(Error.prototype, { constructor: { value: Error } }) as object;
    const system = Object.setPrototypeOf(new Error("connect ECONNREFUSED 127.0.0.1:1"), hidden) as Error;
    expect(safeError(Object.assign(system, { code: "ECONNREFUSED" }))).toMatchObject({
      type: "Error",
      message: "connect ECONNREFUSED 127.0.0.1:1",
    });
    const plain = safeError(new Error("job scheduler not started"));
    expect(plain.message).toBe("job scheduler not started");
    expect(plain.stack).toMatch(/^Error\n\s+at /);
  });

  it("serialises an AggregateError with each of its errors through the same allow-list", () => {
    const agg = new AggregateError(
      [Object.assign(new Error("connect ECONNREFUSED ::1:5432"), { code: "ECONNREFUSED" }), uniqueViolation()],
      "all attempts failed",
    );
    const safe = safeError(agg);
    expect(safe.type).toBe("AggregateError");
    expect(safe.message).toBe("all attempts failed");
    expect(safe.errors).toHaveLength(2);
    expect(safe.errors?.[0]).toMatchObject({ type: "Error", code: "ECONNREFUSED" });
    expect(safe.errors?.[1]).toMatchObject({ type: "DatabaseError", code: "23505", constraint: "auth_user_email_unique" });
    expect(text(safe)).not.toContain("MARKER");
  });

  it("cuts a cause chain deeper than the limit and never serialises a value below it", () => {
    let err: Error = new DrizzleQueryError("select $1", [VALUE], uniqueViolation());
    for (let i = 0; i < 10; i += 1) err = new Error(`level ${i}`, { cause: err });
    const safe = safeError(err);
    let node: SafeError | undefined = safe;
    let depth = 0;
    while (node?.cause) {
      node = node.cause;
      depth += 1;
    }
    expect(depth).toBe(SAFE_ERROR_MAX_DEPTH + 1);
    expect(node).toMatchObject({ type: "Error", truncated: true });
    expect(node).not.toHaveProperty("message");
    expect(text(safe)).not.toContain("MARKER");
  });

  it("logs only the kind of a thrown string or number and reports the string as withheld", () => {
    const { safe, withheld } = safeErrorWithWithheld(VALUE);
    expect(safe).toEqual({ type: "string" });
    expect(withheld).toEqual([VALUE]);
    expect(safeError(42)).toEqual({ type: "number" });
    expect(safeError(null)).toEqual({ type: "null" });
  });

  it("stops at a circular cause", () => {
    const a = new Error("outer");
    const b = new Error("inner", { cause: a });
    (a as { cause?: unknown }).cause = b;
    const safe = safeError(a);
    expect(safe.cause?.type).toBe("Error");
    expect(safe.cause?.cause).toEqual({ type: "Error", truncated: true });
    const self = new Error("self");
    (self as { cause?: unknown }).cause = self;
    expect(safeError(self).cause).toEqual({ type: "Error", truncated: true });
  });

  it("keeps an AppError's code and status, and only the path and code of zod issues", () => {
    expect(safeError(new AppError(409, "matter.archived", { matterId: VALUE }))).toMatchObject({
      type: "AppError",
      code: "matter.archived",
      statusCode: 409,
      message: "matter.archived",
    });
    const parsed = z.object({ email: z.email(), name: z.string().max(2) }).safeParse({ email: VALUE, name: VALUE });
    const safe = safeError(parsed.error);
    expect(safe.type).toBe("ZodError");
    expect(safe.issues).toEqual([
      { path: "email", code: "invalid_format" },
      { path: "name", code: "too_big" },
    ]);
    expect(safe).not.toHaveProperty("message");
    expect(text(safe)).not.toContain("MARKER");
  });

  it("drops the message of an unknown error class and its own members", () => {
    class VendorError extends Error {
      readonly key = VALUE;
    }
    const safe = safeError(new VendorError(`object ${VALUE} not found`));
    expect(safe).toMatchObject({ type: "VendorError" });
    expect(text(safe)).not.toContain("MARKER");
  });

  it("marks its output so the serialisers pass it through unchanged", () => {
    const safe = safeError(new Error("x"));
    expect(isSafeError(safe)).toBe(true);
    expect(safeError(safe)).toBe(safe);
    expect(isSafeError({ type: "Error" })).toBe(false);
  });
});
