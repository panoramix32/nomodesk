// People: the contract shape of a person and of a user, the order of every people list (SPEC §3, §5), the rules of the
// admin writes (patch, audit action, initials) and the last-admin guard (SPEC §6.1). Everything except
// `peopleService` is pure: `assertNotLastAdmin` runs inside the caller's transaction, `sendInviteIfActive` in its own.
import { PROBLEM_CODES, type AuditAction, type Person, type PersonKind, type User } from "@nomodesk/shared";
import { withTransaction, type Db, type Tx } from "../../db/client.js";
import { problem } from "../../lib/problem.js";
import { normalizeEmail } from "../auth/admin.js";
import { peopleRepo } from "./repo.js";

export { compareNames, sortPeople } from "./order.js";

/** The columns a person carries in the contract. */
export interface PersonFields {
  id: string;
  kind: PersonKind;
  fullName: string;
  initials: string;
  roleTitle: string | null;
  office: string | null;
  email: string | null;
  defaultRateCents: number;
  isAdmin: boolean;
  active: boolean;
}

export function toPerson(row: PersonFields): Person {
  return {
    id: row.id,
    kind: row.kind,
    fullName: row.fullName,
    initials: row.initials,
    roleTitle: row.roleTitle,
    office: row.office,
    email: row.email,
    defaultRateCents: row.defaultRateCents,
    isAdmin: row.isAdmin,
    active: row.active,
  };
}

/** A user of the admin screen: the person and whether the invitation is still open (no password set yet). */
export function toUser(row: PersonFields, invitePending: boolean): User {
  return { ...toPerson(row), invitePending };
}

// --- Writes -----------------------------------------------------------------------------------------------------------

/** Trimmed text, or null when empty or absent. */
export function textOrNull(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** Initials from a full name: the first letter of the first and of the last word, upper case, without accents. */
export function deriveInitials(fullName: string): string {
  const words = fullName
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .split(/[\s\-.,]+/u)
    .map((w) => [...w].find((ch) => /\p{L}|\p{N}/u.test(ch)))
    .filter((ch): ch is string => ch !== undefined);
  if (words.length === 0) return "?";
  const letters = words.length === 1 ? [words[0] as string] : [words[0] as string, words[words.length - 1] as string];
  return letters.join("").toLocaleUpperCase("el").slice(0, 4);
}

export interface UserPatchInput {
  fullName?: string | undefined;
  initials?: string | undefined;
  roleTitle?: string | null | undefined;
  office?: string | null | undefined;
  defaultRateCents?: number | undefined;
  isAdmin?: boolean | undefined;
  active?: boolean | undefined;
}

export type PersonSet = Partial<
  Pick<
    PersonFields,
    "fullName" | "initials" | "roleTitle" | "office" | "email" | "defaultRateCents" | "isAdmin" | "active"
  >
>;

/**
 * The columns a user edit really changes, and their names. A member left out keeps its value; `null` clears an
 * optional text. Fields are listed in a fixed order, so the audit meta is stable.
 */
export function buildUserPatch(current: PersonFields, input: UserPatchInput): { set: PersonSet; fields: string[] } {
  const set: PersonSet = {};
  if (input.fullName !== undefined && input.fullName !== current.fullName) set.fullName = input.fullName;
  if (input.initials !== undefined && input.initials !== current.initials) set.initials = input.initials;
  if (input.roleTitle !== undefined && textOrNull(input.roleTitle) !== current.roleTitle)
    set.roleTitle = textOrNull(input.roleTitle);
  if (input.office !== undefined && textOrNull(input.office) !== current.office) set.office = textOrNull(input.office);
  if (input.defaultRateCents !== undefined && input.defaultRateCents !== current.defaultRateCents) {
    set.defaultRateCents = input.defaultRateCents;
  }
  if (input.isAdmin !== undefined && input.isAdmin !== current.isAdmin) set.isAdmin = input.isAdmin;
  if (input.active !== undefined && input.active !== current.active) set.active = input.active;
  return { set, fields: Object.keys(set) };
}

export interface ExternalInput {
  fullName: string;
  initials?: string | undefined;
  roleTitle?: string | null | undefined;
  office?: string | null | undefined;
  email?: string | null | undefined;
  active?: boolean | undefined;
}

/** An external associate's edit: the same rule as a user's, plus the optional e-mail (null clears it). */
export function buildExternalPatch(current: PersonFields, input: ExternalInput): { set: PersonSet; fields: string[] } {
  const { set } = buildUserPatch(current, {
    fullName: input.fullName,
    initials: input.initials,
    roleTitle: input.roleTitle,
    office: input.office,
    active: input.active,
  });
  if (input.email !== undefined) {
    const email = input.email === null ? null : normalizeEmail(input.email);
    if (email !== current.email) set.email = email;
  }
  return { set, fields: Object.keys(set) };
}

/**
 * True when a requested change can take the admin role away from the person: it clears the admin or the active flag.
 * Judged on the request, before the target row is read, so that the guard's locks come first.
 */
export function takesAdminAway(change: { isAdmin?: boolean | undefined; active?: boolean | undefined }): boolean {
  return change.isAdmin === false || change.active === false;
}

/**
 * SPEC §7 "Names of a write row": one row per edit, `deactivate` when it clears the active flag, otherwise
 * `rate_change` when it changes the rate, otherwise `update`.
 */
export function personAuditAction(set: PersonSet): AuditAction {
  if (set.active === false) return "deactivate";
  if (set.defaultRateCents !== undefined) return "rate_change";
  return "update";
}

// --- The last-admin guard ---------------------------------------------------------------------------------------------

/** True when removing `personId` from the active admins leaves at least one. */
export function leavesAnAdmin(activeAdminIds: readonly string[], personId: string): boolean {
  return activeAdminIds.some((id) => id !== personId);
}

/** Mails an invitation link to a person's login (`app.authAdmin.sendInvite`). */
export type InviteSender = (personId: string) => Promise<{ sent: boolean }>;

export const peopleService = {
  /**
   * The invitation mail, sent after the invitation's (or the resend's) commit, only while the person is still an active
   * user: false, and nothing sent, when a deactivation won the race. The person row stays share-locked while the link
   * is stored and mailed, so a deactivation that starts meanwhile waits and then voids that link with the others. A
   * mail failure is the caller's to handle (it propagates).
   */
  async sendInviteIfActive(db: Db, practiceId: string, personId: string, sendInvite: InviteSender): Promise<boolean> {
    return withTransaction(db, async (tx) => {
      if (!(await peopleRepo.lockActiveUserShared(tx, practiceId, personId))) return false;
      return (await sendInvite(personId)).sent;
    });
  },

  /**
   * The last-admin guard (SPEC §6.1), one place for every path that can take an admin away (`PATCH /users/:personId`
   * here, `DELETE /users/:personId` in the privacy module). Locks every active admin row of the practice `for update`
   * in id order, then throws 409 `people.last-admin` when no active admin other than `personId` remains.
   *
   * Concurrency: two admins demoting or deactivating each other at the same moment both reach this lock; the second
   * waits for the first to commit, and Postgres then re-checks the `is_admin and active` condition on the rows the
   * first changed, so the second sees one admin left (itself the target) and is refused. Call it before locking the
   * target row: every caller then takes the admin rows in the same order and two such writes cannot deadlock.
   */
  async assertNotLastAdmin(tx: Tx, practiceId: string, personId: string): Promise<void> {
    const admins = await peopleRepo.lockActiveAdminIds(tx, practiceId);
    if (!leavesAnAdmin(admins, personId)) throw problem(409, PROBLEM_CODES.peopleLastAdmin);
  },
};
