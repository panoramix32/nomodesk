import { PersonSchema, UserSchema } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import type { Tx } from "../../db/client.js";
import { problem } from "../../lib/problem.js";
import { adminsWhoCanSignIn, invitePendingOf } from "./repo.js";
import {
  buildExternalPatch,
  buildUserPatch,
  compareNames,
  deriveInitials,
  isDatabaseError,
  isRemovedPerson,
  leavesAnAdmin,
  mailFailureOf,
  peopleService,
  personAuditAction,
  revivesRemoved,
  sortPeople,
  takesAdminAway,
  toPerson,
  toUser,
} from "./service.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("people order", () => {
  it("puts users before external associates, each by accent- and case-insensitive name", () => {
    const sorted = sortPeople([
      { id: id(1), kind: "external" as const, fullName: "Άλφα Εξωτερικός" },
      { id: id(2), kind: "user" as const, fullName: "Ωμέγα" },
      { id: id(3), kind: "user" as const, fullName: "έψιλον" },
      { id: id(4), kind: "user" as const, fullName: "Άγγελος" },
    ]);
    expect(sorted.map((p) => p.fullName)).toEqual(["Άγγελος", "έψιλον", "Ωμέγα", "Άλφα Εξωτερικός"]);
  });

  it("compares names by their normalised form, then by the exact text", () => {
    expect(compareNames("Βήτα", "βητα")).not.toBe(0);
    expect(compareNames("Άλφα", "Βήτα")).toBeLessThan(0);
    expect(compareNames("Ίδιο", "Ίδιο")).toBe(0);
  });
});

describe("person shape", () => {
  it("maps a row to the contract and drops columns the contract does not carry", () => {
    const row = {
      id: id(1),
      kind: "user" as const,
      fullName: "Μαρία",
      initials: "ΜΘ",
      roleTitle: null,
      office: "Κέντρο",
      email: "m@example.test",
      defaultRateCents: 15000,
      isAdmin: true,
      active: true,
      authUserId: "auth-1",
    };
    const person = toPerson(row);
    expect(PersonSchema.parse(person)).toEqual(person);
    expect(person).not.toHaveProperty("authUserId");
  });
});

const USER = {
  id: id(9),
  kind: "user" as const,
  fullName: "Θοδωρής Λαζαρίδης",
  initials: "ΘΛ",
  roleTitle: "Δικηγόρος",
  office: null,
  email: "tl@example.test",
  defaultRateCents: 11_000,
  isAdmin: false,
  active: true,
};

describe("user edit", () => {
  it("lists only the fields that really change, in a fixed order", () => {
    const { set, fields } = buildUserPatch(USER, {
      fullName: USER.fullName,
      defaultRateCents: 12_500,
      office: "  ",
      roleTitle: " Συνεργάτης ",
    });
    expect(set).toEqual({ roleTitle: "Συνεργάτης", defaultRateCents: 12_500 });
    expect(fields).toEqual(["roleTitle", "defaultRateCents"]);
  });

  it("changes nothing when every member equals the stored value or is left out", () => {
    expect(
      buildUserPatch(USER, { fullName: USER.fullName, office: null, active: true, isAdmin: false }).fields,
    ).toEqual([]);
  });

  it("names the audit row deactivate before rate_change before update", () => {
    expect(personAuditAction({ active: false, defaultRateCents: 1, fullName: "Χ" })).toBe("deactivate");
    expect(personAuditAction({ defaultRateCents: 1, fullName: "Χ" })).toBe("rate_change");
    expect(personAuditAction({ fullName: "Χ" })).toBe("update");
    expect(personAuditAction({ active: true })).toBe("update");
    expect(personAuditAction({ isAdmin: false })).toBe("update");
  });

  it("asks the last-admin guard only for a request that clears the admin or the active flag", () => {
    expect(takesAdminAway({ isAdmin: false })).toBe(true);
    expect(takesAdminAway({ active: false })).toBe(true);
    expect(takesAdminAway({ isAdmin: true, active: true })).toBe(false);
    expect(takesAdminAway({})).toBe(false);
  });
});

describe("external associate edit", () => {
  it("normalises the e-mail, clears it with null and keeps it when left out", () => {
    const external = { ...USER, kind: "external" as const, email: "x@example.test" };
    expect(buildExternalPatch(external, { fullName: USER.fullName, email: " X@Example.TEST " }).fields).toEqual([]);
    expect(buildExternalPatch(external, { fullName: USER.fullName, email: null }).set).toEqual({ email: null });
    expect(buildExternalPatch(external, { fullName: "Νέο Όνομα" }).set).toEqual({ fullName: "Νέο Όνομα" });
    expect(buildExternalPatch(external, { fullName: USER.fullName, active: false }).set).toEqual({ active: false });
  });
});

describe("the last-admin rule", () => {
  it("leaves an admin only when an active admin other than the person remains", () => {
    expect(leavesAnAdmin([id(1)], id(1))).toBe(false);
    expect(leavesAnAdmin([], id(1))).toBe(false);
    expect(leavesAnAdmin([id(1), id(2)], id(1))).toBe(true);
    expect(leavesAnAdmin([id(1)], id(2))).toBe(true);
  });

  it("refuses with 409 people.last-admin inside the guard when the locked admins are the person alone", async () => {
    const tx = fakeAdminTx([id(1)]);
    await expect(peopleService.assertNotLastAdmin(tx, id(100), id(1))).rejects.toMatchObject({
      status: 409,
      code: "people.last-admin",
    });
    await expect(
      peopleService.assertNotLastAdmin(fakeAdminTx([id(1), id(2)]), id(100), id(1)),
    ).resolves.toBeUndefined();
  });

  it("does not count another admin whose login has no password yet, or who has no login", async () => {
    for (const other of [
      { id: id(2), login: true, password: false },
      { id: id(2), login: false },
    ]) {
      await expect(peopleService.assertNotLastAdmin(fakeAdminTx([id(1), other]), id(100), id(1))).rejects.toMatchObject(
        {
          status: 409,
          code: "people.last-admin",
        },
      );
    }
  });

  it("counts the other admin once the password is set", async () => {
    const tx = fakeAdminTx([id(1), { id: id(2), login: true, password: true }]);
    await expect(peopleService.assertNotLastAdmin(tx, id(100), id(1))).resolves.toBeUndefined();
  });

  it("keeps the admins whose login has a password, in the locked order", () => {
    const rows = [
      { id: id(1), authUserId: "a1" },
      { id: id(2), authUserId: null },
      { id: id(3), authUserId: "a3" },
      { id: id(4), authUserId: "a4" },
    ];
    expect(adminsWhoCanSignIn(rows, new Set(["a4", "a1"]))).toEqual([id(1), id(4)]);
    expect(adminsWhoCanSignIn(rows, new Set())).toEqual([]);
  });
});

describe("a removed person", () => {
  const user = (authUserId: string | null) => ({ kind: "user" as const, authUserId });

  it("is a user whose login is gone; a deactivated or invited user and an external associate are not", () => {
    expect(isRemovedPerson(user(null))).toBe(true);
    expect(isRemovedPerson(user("auth-1"))).toBe(false);
    expect(isRemovedPerson({ kind: "external", authUserId: null })).toBe(false);
  });

  it("is refused only when the edit asks to make him active or admin", () => {
    expect(revivesRemoved(user(null), { active: true })).toBe(true);
    expect(revivesRemoved(user(null), { isAdmin: true })).toBe(true);
    expect(revivesRemoved(user(null), { active: true, isAdmin: false })).toBe(true);
    expect(revivesRemoved(user(null), { active: false, isAdmin: false })).toBe(false);
    expect(revivesRemoved(user(null), {})).toBe(false);
    expect(revivesRemoved(user("auth-1"), { active: true, isAdmin: true })).toBe(false);
    expect(revivesRemoved({ kind: "external", authUserId: null }, { active: true })).toBe(false);
  });
});

describe("a failed invitation send", () => {
  it("answers 502 mail.failed for a mail error, carrying nothing of its text", () => {
    for (const error of [
      Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:2525"), { code: "ESOCKET" }),
      Object.assign(new Error("Greeting never received"), { code: "ETIMEDOUT" }),
      Object.assign(new Error("550 recipient rejected"), { code: "EENVELOPE", responseCode: 550 }),
      Object.assign(new Error("535 auth failed"), { code: "EAUTH" }),
      "a string thrown",
    ]) {
      const failure = mailFailureOf(error);
      expect(failure).toMatchObject({ status: 502, code: "mail.failed" });
      expect(JSON.stringify(failure)).not.toMatch(/ECONNREFUSED|recipient|Greeting|auth failed/);
    }
  });

  it("leaves a problem answer and a database error to the caller", () => {
    expect(mailFailureOf(problem(404, "not.found"))).toBeNull();
    const pgError = Object.assign(new Error("deadlock detected"), { severity: "ERROR", code: "40P01", routine: "x" });
    expect(isDatabaseError(pgError)).toBe(true);
    expect(mailFailureOf(pgError)).toBeNull();
    expect(mailFailureOf(Object.assign(new Error("Failed query"), { cause: pgError }))).toBeNull();
    const named = Object.assign(new Error("x"), { name: "DatabaseError" });
    expect(isDatabaseError(named)).toBe(true);
    expect(isDatabaseError(new Error("plain"))).toBe(false);
  });
});

describe("initials", () => {
  it("takes the first letter of the first and the last word, upper case, without accents", () => {
    expect(deriveInitials("Γιώργος Δήμου")).toBe("ΓΔ");
    expect(deriveInitials("άννα μαρία δήμου")).toBe("ΑΔ");
    expect(deriveInitials("Ελένη")).toBe("Ε");
    expect(deriveInitials("Jean-Luc Picard")).toBe("JP");
    expect(deriveInitials("  ...  ")).toBe("?");
  });
});

describe("invitation state", () => {
  it("is pending for a user with a login and no password, never for an external or a user without a login", () => {
    const withPassword = new Set(["auth-2"]);
    expect(invitePendingOf({ kind: "user", authUserId: "auth-1" }, withPassword)).toBe(true);
    expect(invitePendingOf({ kind: "user", authUserId: "auth-2" }, withPassword)).toBe(false);
    expect(invitePendingOf({ kind: "user", authUserId: null }, withPassword)).toBe(false);
    expect(invitePendingOf({ kind: "external", authUserId: null }, withPassword)).toBe(false);
  });

  it("adds the invitation state to the person shape", () => {
    expect(UserSchema.parse(toUser(USER, true))).toEqual({ ...toPerson(USER), invitePending: true });
  });
});

/**
 * A transaction double for the guard: its locking select answers the given admin rows (the query builder chain of the
 * repo), and the credential lookup that follows answers the logins marked `password: true`.
 */
function fakeAdminTx(admins: Array<string | { id: string; login?: boolean; password?: boolean }>): Tx {
  const rows = admins.map((a) => (typeof a === "string" ? { id: a, login: true, password: true } : a));
  const locked = rows.map((r) => ({ id: r.id, authUserId: r.login === false ? null : `auth-${r.id}` }));
  const credentials = rows.filter((r) => r.login !== false && r.password).map((r) => ({ userId: `auth-${r.id}` }));
  const lockChain = { orderBy: () => lockChain, for: async () => locked };
  const where = () => ({
    ...lockChain,
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(credentials).then(resolve, reject),
  });
  const chain = { from: () => ({ where }) };
  return { select: () => chain } as unknown as Tx;
}
