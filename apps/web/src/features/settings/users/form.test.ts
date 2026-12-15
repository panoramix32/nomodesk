// Builder tests of the person forms: local checks, the bodies sent, and how a failed write is classified.
import { ApiError } from "@nomodesk/api-client";
import { PROBLEM_CODES, type Person, type User } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import {
  buildExternal,
  buildInvite,
  buildUserPatch,
  checkDraft,
  draftOf,
  EMPTY_DRAFT,
  countExternals,
  hasUserWithEmail,
  shellQuote,
  isLastActiveAdmin,
} from "./form";
import { classifyUserWrite } from "./problem";

const base: Person = {
  id: "00000001-0000-4000-8000-000000000001",
  kind: "user",
  fullName: "Nikos P",
  initials: "NP",
  roleTitle: "Lawyer",
  office: null,
  email: "n@example.test",
  defaultRateCents: 11_000,
  isAdmin: false,
  active: true,
};
const user = (change: Partial<User> = {}): User => ({ ...base, invitePending: false, ...change });

describe("the person forms", () => {
  it("sends only what changed, the rate as cents", () => {
    expect(buildUserPatch(base, draftOf(base))).toEqual({});
    expect(buildUserPatch(base, { ...draftOf(base), rate: "125" })).toEqual({ defaultRateCents: 12_500 });
    expect(buildUserPatch(base, { ...draftOf(base), rate: "" })).toEqual({ defaultRateCents: 0 });
    expect(buildUserPatch(base, { ...draftOf(base), roleTitle: "  ", office: " Center " })).toEqual({
      roleTitle: null,
      office: "Center",
    });
  });

  it("checks required fields, lengths, the e-mail shape and the rate before any request", () => {
    expect(checkDraft("invite", EMPTY_DRAFT).map((f) => `${f.field}:${f.key}`)).toEqual([
      "fullName:required",
      "email:required",
    ]);
    expect(checkDraft("invite", { ...EMPTY_DRAFT, fullName: "A", email: "no-at" }).map((f) => f.key)).toEqual([
      "emailFormat",
    ]);
    expect(
      checkDraft("edit", { ...draftOf(base), initials: "ABCDE", rate: "-1" }).map((f) => `${f.field}:${f.key}`),
    ).toEqual(["initials:tooLong", "rate:negative"]);
    expect(checkDraft("external", { ...EMPTY_DRAFT, fullName: "A", rate: "abc" })).toEqual([]);
  });

  it("builds the invitation and the associate bodies from trimmed text", () => {
    expect(
      buildInvite({ ...EMPTY_DRAFT, fullName: " Giorgos  Neos ", email: " g@example.test ", rate: "1.500" }, true),
    ).toEqual({
      fullName: "Giorgos Neos",
      email: "g@example.test",
      roleTitle: null,
      office: null,
      defaultRateCents: 150_000,
      isAdmin: true,
    });
    expect(buildExternal({ ...EMPTY_DRAFT, fullName: "Marina", roleTitle: "Notary" })).toEqual({
      fullName: "Marina",
      roleTitle: "Notary",
      email: null,
    });
  });

  it("finds an entry after an unanswered create by address or by name and role", () => {
    expect(hasUserWithEmail([user()], " N@EXAMPLE.test")).toBe(true);
    expect(hasUserWithEmail([user()], "other@example.test")).toBe(false);
    const external: Person = { ...base, kind: "external", fullName: "Μαρίνα Κώστα", roleTitle: "Συμβολαιογράφος" };
    expect(countExternals([external, external], { fullName: "ΜΑΡΙΝΑ ΚΩΣΤΑ", roleTitle: "συμβολαιογραφος" })).toBe(2);
    expect(countExternals([external], { fullName: "Μαρίνα Κώστα", roleTitle: null })).toBe(0);
  });

  it("quotes an address as one shell word, an apostrophe included", () => {
    expect(shellQuote("g@example.test")).toBe("'g@example.test'");
    expect(shellQuote("o'neil@example.test")).toBe("'o'\\''neil@example.test'");
  });

  it("knows the last active administrator", () => {
    const admin = user({ id: "a", isAdmin: true });
    const second = user({ id: "b", isAdmin: true });
    const inactive = user({ id: "c", isAdmin: true, active: false });
    expect(isLastActiveAdmin([admin, user()], admin)).toBe(true);
    expect(isLastActiveAdmin([admin, inactive], admin)).toBe(true);
    expect(isLastActiveAdmin([admin, second], admin)).toBe(false);
    expect(isLastActiveAdmin([admin], user())).toBe(false);
  });
});

describe("a failed write of the users section", () => {
  const api = (status: number, code: string, errors?: { path: string; code: string }[]) =>
    new ApiError({ status, code, requestId: "r", ...(errors ? { errors } : {}) });

  it("is unknown without an answer or after a server fault", () => {
    expect(classifyUserWrite(api(0, "network.unreachable"), ["fullName"])).toEqual({ kind: "unknown" });
    expect(classifyUserWrite(api(500, PROBLEM_CODES.internal), ["fullName"])).toEqual({ kind: "unknown" });
    expect(classifyUserWrite(api(200, "response.invalid"), ["fullName"])).toEqual({ kind: "unknown" });
  });

  it("puts the duplicate e-mail and path codes on their fields, and the last-admin rule apart", () => {
    expect(classifyUserWrite(api(409, PROBLEM_CODES.personDuplicateEmail), ["email"])).toEqual({
      kind: "fields",
      codes: { email: PROBLEM_CODES.personDuplicateEmail },
    });
    expect(
      classifyUserWrite(
        api(400, PROBLEM_CODES.validation, [
          { path: "defaultRateCents", code: "amount.too-large" },
          { path: "fullName", code: "control-character" },
        ]),
        ["fullName", "rate"],
      ),
    ).toEqual({ kind: "fields", codes: { rate: "amount.too-large", fullName: "control-character" } });
    expect(classifyUserWrite(api(409, PROBLEM_CODES.peopleLastAdmin), [])).toEqual({ kind: "lastAdmin" });
  });

  it("is a refusal for anything else, also a field the form does not show", () => {
    const forbidden = api(403, PROBLEM_CODES.forbidden);
    expect(classifyUserWrite(forbidden, ["fullName"])).toEqual({ kind: "refused", error: forbidden });
    const offField = api(400, PROBLEM_CODES.validation, [{ path: "office", code: "encoding" }]);
    expect(classifyUserWrite(offField, ["fullName"])).toEqual({ kind: "refused", error: offField });
    expect(classifyUserWrite(new Error("x"), ["fullName"])).toEqual({ kind: "refused", error: null });
  });
});
