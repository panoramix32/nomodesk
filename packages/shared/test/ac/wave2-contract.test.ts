// Wave 2 acceptance tests of the shared package (SPEC §4.11, §5.3): the Greek-first name order and the additions to the
// contract. The new function is read from the package namespace, so a missing export fails an assertion, not an import.
import { describe, expect, it } from "vitest";
import * as shared from "@nomodesk/shared";
import { ClientCardResponse, LookupResponse, OpenMatterRequest, PROBLEM_CODES, RegisterResponse } from "@nomodesk/shared";

const compare = (): ((a: string, b: string) => number) => {
  const fn = (shared as Record<string, unknown>).compareNamesGreekFirst;
  expect(typeof fn, "compareNamesGreekFirst is exported by @nomodesk/shared").toBe("function");
  return fn as (a: string, b: string) => number;
};

const sortWith = (names: string[]) => [...names].sort(compare());

describe("AC-DOM-14: names sort Greek first", () => {
  it("AC-DOM-14: the seven names of the example come out Greek before Latin and anything else last, ignoring case and accents", () => {
    const sorted = sortWith(["Nordwind Logistics GmbH", "Ωμέγα Α.Ε.", "άλφα ΕΠΕ", "ΑΛΦΑ ΕΠΕ", "Βήτα Ο.Ε.", "acme ltd", "3Δ Μελέτες"]);
    expect(sorted).toEqual(["ΑΛΦΑ ΕΠΕ", "άλφα ΕΠΕ", "Βήτα Ο.Ε.", "Ωμέγα Α.Ε.", "acme ltd", "Nordwind Logistics GmbH", "3Δ Μελέτες"]);
  });

  it("AC-DOM-14: accents and final sigma do not change the alphabetical place of a Greek name", () => {
    expect(sortWith(["Ωμέγα", "Ήλιος", "Άλφα", "Ίρις", "Έβα", "Δέλτα"])).toEqual(["Άλφα", "Δέλτα", "Έβα", "Ήλιος", "Ίρις", "Ωμέγα"]);
    expect(sortWith(["Σταύρος", "Σάββας", "Σοφία"])).toEqual(["Σάββας", "Σοφία", "Σταύρος"]);
  });

  it("AC-DOM-14: two names with the same normalised text are ordered by the code points of the names as written, and the comparison is antisymmetric", () => {
    const sorted = sortWith(["άλφα", "ΑΛΦΑ", "Άλφα"]);
    expect(sorted).toEqual(["Άλφα", "ΑΛΦΑ", "άλφα"]);
    const fn = compare();
    for (const [a, b] of [["Άλφα", "ΑΛΦΑ"], ["ΑΛΦΑ", "άλφα"], ["Βήτα Ο.Ε.", "acme ltd"], ["acme ltd", "3Δ Μελέτες"]] as const) {
      expect(Math.sign(fn(a, b)), `${a} against ${b}`).toBe(-Math.sign(fn(b, a)));
      expect(Math.sign(fn(a, b)), `${a} before ${b}`).toBe(-1);
    }
    expect(fn("Βήτα Ο.Ε.", "Βήτα Ο.Ε.")).toBe(0);
  });
});

const ID = "11111111-1111-4111-8111-111111111111";
const ID2 = "22222222-2222-4222-8222-222222222222";
const DAY = "2026-12-14";
const INSTANT = "2026-12-14T07:00:00.000Z";

const register = {
  groupBy: "client", categoryId: null, groups: [], clientsWithoutActiveMatter: [], categoryIndex: [], totalActive: 0,
  dueCounts: { overdue: 0, today: 0 },
};
const clientCard = {
  client: {
    id: ID, name: "Δοκιμαστικός Πελάτης", shortName: null, type: "legal", taxId: null, city: null, contactName: null, phone: null,
    email: null, dropboxRef: null, clientSince: null, createdAt: INSTANT, updatedAt: INSTANT,
  },
  activeMatters: [], archivedMatters: [], lastEvent: null, nextStep: null,
};
const lookup = { mode: "recent", clients: [], matters: [] };

describe("AC-CONTRACT-3: the contract of wave 2", () => {
  it("AC-CONTRACT-3: PROBLEM_CODES names action.done and time.day-limit", () => {
    const codes = PROBLEM_CODES as Record<string, string | undefined>;
    expect(codes.actionDone).toBe("action.done");
    expect(codes.timeDayLimit).toBe("time.day-limit");
  });

  it("AC-CONTRACT-3: OpenMatterRequest accepts a valid body that carries steps and refuses the same body carrying rateCents", () => {
    const valid = { clientId: ID, categoryId: ID2, title: "Φάκελος δοκιμής", leadPersonId: ID };
    expect(OpenMatterRequest.safeParse(valid).success, "the valid body").toBe(true);
    expect(OpenMatterRequest.safeParse({ ...valid, steps: [{ title: "x" }] }).success, "with steps").toBe(true);
    expect(OpenMatterRequest.safeParse({ ...valid, steps: [{ title: "x" }], rateCents: 1 }).success, "with rateCents").toBe(false);
    expect(OpenMatterRequest.safeParse({ ...valid, rateCents: 1 }).success, "with rateCents only").toBe(false);
  });

  it("AC-CONTRACT-3: RegisterResponse refuses an otherwise valid answer without businessDate and keeps it when present", () => {
    expect(RegisterResponse.safeParse({ ...register, businessDate: DAY }).data).toMatchObject({ businessDate: DAY, dueCounts: { overdue: 0, today: 0 } });
    expect(RegisterResponse.safeParse(register).success, "without businessDate").toBe(false);
    expect(RegisterResponse.safeParse({ ...register, businessDate: "2026-02-31" }).success, "an impossible date").toBe(false);
  });

  it("AC-CONTRACT-3: ClientCardResponse refuses an otherwise valid answer without businessDate and keeps it when present", () => {
    expect(ClientCardResponse.safeParse({ ...clientCard, businessDate: DAY }).data).toMatchObject({ businessDate: DAY });
    expect(ClientCardResponse.safeParse(clientCard).success, "without businessDate").toBe(false);
  });

  it("AC-CONTRACT-3: LookupResponse refuses an otherwise valid answer without businessDate and keeps it when present", () => {
    expect(LookupResponse.safeParse({ ...lookup, businessDate: DAY }).data).toMatchObject({ businessDate: DAY });
    expect(LookupResponse.safeParse(lookup).success, "without businessDate").toBe(false);
  });
});
