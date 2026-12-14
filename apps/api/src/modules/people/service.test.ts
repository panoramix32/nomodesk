import { PersonSchema } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { compareNames, sortPeople, toPerson } from "./service.js";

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
      id: id(1), kind: "user" as const, fullName: "Μαρία", initials: "ΜΘ", roleTitle: null, office: "Κέντρο",
      email: "m@example.test", defaultRateCents: 15000, isAdmin: true, active: true, authUserId: "auth-1",
    };
    const person = toPerson(row);
    expect(PersonSchema.parse(person)).toEqual(person);
    expect(person).not.toHaveProperty("authUserId");
  });
});
