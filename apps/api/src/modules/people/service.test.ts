import { PersonSchema, UserSchema } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import type { Tx } from "../../db/client.js";
import { invitePendingOf } from "./repo.js";
import {
  buildExternalPatch,
  buildUserPatch,
  compareNames,
  deriveInitials,
  leavesAnAdmin,
  peopleService,
  personAuditAction,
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

/** A transaction double whose locking select answers the given admin ids (the query builder chain of the repo). */
function fakeAdminTx(adminIds: string[]): Tx {
  const chain = {
    from: () => chain,
    where: () => chain,
    orderBy: () => chain,
    for: async () => adminIds.map((value) => ({ id: value })),
  };
  return { select: () => chain } as unknown as Tx;
}
