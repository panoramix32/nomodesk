// The people module (SPEC §5, §6, §6.1, §7). Read side: `GET /people`, the active users and external associates for the
// owner, author and people pickers. Admin side (T-23): `GET /users`, the invitation (`POST /users`), the user edit
// (`PATCH /users/:personId`, with the last-admin guard), `POST /users/:personId/resend-invite`, and the external
// associates (`POST /externals`, `PATCH /externals/:personId`).
//
// Rules every admin handler here keeps:
//   - admin only: the default-deny hook answers 403 before the body is read, and each handler checks again
//     (`requireAdmin`);
//   - practice scope: every person is read and written through `peopleRepo` with the caller's practice; a person of
//     another practice, or of the wrong kind (an external on `/users`, a user on `/externals`), answers 404;
//   - one audit row per write, in the write's transaction, with ids and field names only (SPEC §7 "Names of a write
//     row"); an edit that changes nothing writes nothing and no row;
//   - the invitation and its mail use the login administration of the auth module (`app.authAdmin`): a login without a
//     password, and a single-use set-password link valid 7 days whose token is stored only as a hash. The mail is sent
//     after the commit; with mail disabled nothing is attempted and the answer says `inviteSent: false`;
//   - no e-mail address, token or link reaches a log line or an audit row.
import { PROBLEM_CODES, routes } from "@nomodesk/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { withTransaction } from "../../db/client.js";
import { auditEntryFor } from "../../lib/audit.js";
import { problem } from "../../lib/problem.js";
import { defineRoute } from "../../lib/route.js";
import { normalizeEmail } from "../auth/admin.js";
import { revokeForPerson } from "../ical/service.js";
import { requireAuth } from "../practice/auth.js";
import { fieldConflict, isUniqueViolation, requireAdmin } from "./guard.js";
import { invitePendingOf, peopleRepo, type PersonRow } from "./repo.js";
import {
  buildExternalPatch,
  buildUserPatch,
  deriveInitials,
  mailFailureOf,
  peopleService,
  personAuditAction,
  revivesRemoved,
  takesAdminAway,
  textOrNull,
  toPerson,
  toUser,
} from "./service.js";

export default async function peopleRoutes(app: FastifyInstance): Promise<void> {
  /** The user shape of a row, with its invitation state read from the login tables. */
  const userOf = async (row: PersonRow) => {
    const withPassword = await peopleRepo.loginsWithPassword(app.db, row.authUserId ? [row.authUserId] : []);
    return toUser(row, invitePendingOf(row, withPassword));
  };

  defineRoute(app, routes.peopleList, async (request) => {
    const auth = requireAuth(request);
    const rows = await peopleRepo.listActive(app.db, auth.practiceId);
    await app.audit.record(
      app.db,
      auditEntryFor(request, { action: "view", entityType: "people", meta: { count: rows.length } }),
    );
    return { people: rows.map(toPerson) };
  });

  // GET /users: every user (active or not) with the invitation state, and every external associate. It carries names
  // and e-mails like GET /people, so it is recorded as a view.
  defineRoute(app, routes.usersList, async (request) => {
    const auth = requireAdmin(request);
    const rows = await peopleRepo.listAll(app.db, auth.practiceId);
    const users = rows.filter((r) => r.kind === "user");
    const externals = rows.filter((r) => r.kind === "external");
    const withPassword = await peopleRepo.loginsWithPassword(
      app.db,
      users.flatMap((u) => (u.authUserId ? [u.authUserId] : [])),
    );
    await app.audit.record(
      app.db,
      auditEntryFor(request, { action: "view", entityType: "users", meta: { count: rows.length } }),
    );
    return {
      users: users.map((u) => toUser(u, invitePendingOf(u, withPassword))),
      externals: externals.map(toPerson),
    };
  });

  // POST /users: the person and a login without a password in one transaction with the `invite` row; the mail after the
  // commit. An e-mail that already belongs to a user of the practice (active or not) or to any login answers the same
  // 409, so the answer tells nothing about whose it is.
  defineRoute(app, routes.userInvite, async (request) => {
    const auth = requireAdmin(request);
    const body = request.body;
    const email = normalizeEmail(body.email);
    const created = await withTransaction(app.db, async (tx) => {
      if (await peopleRepo.emailTaken(tx, auth.practiceId, email))
        throw fieldConflict("email", PROBLEM_CODES.personDuplicateEmail);
      try {
        const { authUserId } = await app.authAdmin.createInvitedUser(tx, { email, name: body.fullName });
        const row = await peopleRepo.insert(tx, auth.practiceId, {
          kind: "user",
          fullName: body.fullName,
          initials: body.initials ?? deriveInitials(body.fullName),
          roleTitle: textOrNull(body.roleTitle),
          office: textOrNull(body.office),
          email,
          defaultRateCents: body.defaultRateCents,
          isAdmin: body.isAdmin,
          active: true,
          authUserId,
        });
        await app.audit.record(
          tx,
          auditEntryFor(request, {
            action: "invite",
            entityType: "person",
            entityId: row.id,
            meta: { fields: invitedFields(row) },
          }),
        );
        return row;
      } catch (error) {
        // Two invitations of one address at once: the login table's unique e-mail decides, with the same answer.
        if (isUniqueViolation(error)) throw fieldConflict("email", PROBLEM_CODES.personDuplicateEmail);
        throw error;
      }
    });
    const inviteSent = await sendInvitation(request, auth.practiceId, created.id);
    return { user: toUser(created, true), inviteSent };
  });

  /**
   * Mails the invitation after the commit; false when mail is disabled (nothing attempted), when a deactivation won the
   * race (nothing sent, see `peopleService.sendInviteIfActive`) or when the mail server refused it.
   */
  async function sendInvitation(request: FastifyRequest, practiceId: string, personId: string): Promise<boolean> {
    if (!app.mailer.enabled) return false;
    try {
      return await peopleService.sendInviteIfActive(app.db, practiceId, personId, (id) => app.authAdmin.sendInvite(id));
    } catch (err) {
      // The user exists and the admin can resend; the error is logged by class and code only (plugins/logging.ts).
      request.log.warn({ err }, "invitation mail not sent");
      return false;
    }
  }

  // PATCH /users/:personId: one audit row, `deactivate` > `rate_change` > `update` (SPEC §7). A change that clears the
  // admin or the active flag passes the last-admin guard first, which locks the admin rows before the target row (the
  // lock order every caller of the guard follows). Deactivation ends the user's sessions, voids open invitation and
  // reset links and removes the user's calendar feed in the same transaction (ruling W3-INT-3: a reactivated user makes
  // a new link; the old URL stays dead). The feed removal writes its own `feed_revoke` row, before the person's row and
  // only when a feed existed; the session resolver and the feed lookup also refuse an inactive person.
  defineRoute(app, routes.userUpdate, async (request) => {
    const auth = requireAdmin(request);
    const { personId } = request.params;
    const body = request.body;
    const row = await withTransaction(app.db, async (tx) => {
      if (takesAdminAway(body)) {
        await peopleService.assertNotLastAdmin(tx, auth.practiceId, personId);
      }
      const current = await peopleRepo.lockById(tx, auth.practiceId, personId, "user");
      if (!current) throw problem(404, PROBLEM_CODES.notFound);
      // A removed person (no login any more) is never made active or admin again: judged on the request, after the row
      // is locked and before any change, so nothing is written and no audit row is added.
      if (revivesRemoved(current, body)) throw problem(409, PROBLEM_CODES.personRemoved);
      const { set, fields } = buildUserPatch(current, body);
      if (fields.length === 0) return current;
      const updated = await peopleRepo.update(tx, auth.practiceId, personId, set);
      if (set.active === false) {
        if (current.authUserId) {
          await peopleRepo.deleteSessions(tx, current.authUserId);
          await peopleRepo.deleteVerifications(tx, current.authUserId);
        }
        const feedRevoked = await revokeForPerson(tx, auth.practiceId, personId);
        if (feedRevoked) await app.audit.record(tx, auditEntryFor(request, feedRevoked));
      }
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: personAuditAction(set),
          entityType: "person",
          entityId: personId,
          meta: { fields },
        }),
      );
      return updated;
    });
    return userOf(row);
  });

  // POST /users/:personId/resend-invite: 409 `mail.disabled` without mail (nothing attempted); 404 for a person who is
  // not an active user with an open invitation (no login, or a password already set). Earlier links of the login are
  // voided, so only the newest one works. The mail goes out after the commit and only while the person is still active
  // (a deactivation that won the race leaves nothing sent).
  defineRoute(app, routes.userResendInvite, async (request) => {
    const auth = requireAdmin(request);
    const { personId } = request.params;
    const person = await peopleRepo.getById(app.db, auth.practiceId, personId);
    if (!person || person.kind !== "user") throw problem(404, PROBLEM_CODES.notFound);
    if (!app.mailer.enabled) throw problem(409, PROBLEM_CODES.mailDisabled);
    await withTransaction(app.db, async (tx) => {
      const locked = await peopleRepo.lockById(tx, auth.practiceId, personId, "user");
      const authUserId = locked?.authUserId ?? null;
      if (!locked || !locked.active || !authUserId) throw problem(404, PROBLEM_CODES.notFound);
      const withPassword = await peopleRepo.loginsWithPassword(tx, [authUserId]);
      if (!invitePendingOf(locked, withPassword)) throw problem(404, PROBLEM_CODES.notFound);
      await peopleRepo.deleteVerifications(tx, authUserId);
      await app.audit.record(
        tx,
        auditEntryFor(request, { action: "resend_invite", entityType: "person", entityId: personId }),
      );
    });
    try {
      await peopleService.sendInviteIfActive(app.db, auth.practiceId, personId, (id) => app.authAdmin.sendInvite(id));
    } catch (err) {
      // The resend is committed (earlier links void, `resend_invite` written), so the admin can simply resend. A mail
      // failure answers 502 `mail.failed` with nothing of the server's text; the error is logged by class and code only
      // (plugins/logging.ts), never with the address or the link.
      const failure = mailFailureOf(err);
      if (!failure) throw err;
      request.log.warn({ err }, "invitation mail not sent");
      throw failure;
    }
  });

  // POST /externals: a person of kind `external`, never a login, never an admin, rate 0 (SPEC §4.3).
  defineRoute(app, routes.externalCreate, async (request) => {
    const auth = requireAdmin(request);
    const body = request.body;
    return withTransaction(app.db, async (tx) => {
      const row = await peopleRepo.insert(tx, auth.practiceId, {
        kind: "external",
        fullName: body.fullName,
        initials: body.initials ?? deriveInitials(body.fullName),
        roleTitle: textOrNull(body.roleTitle),
        office: textOrNull(body.office),
        email: body.email ? normalizeEmail(body.email) : null,
        defaultRateCents: 0,
        isAdmin: false,
        active: body.active ?? true,
        authUserId: null,
      });
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: "create",
          entityType: "person",
          entityId: row.id,
          meta: { fields: externalFields(row) },
        }),
      );
      return toPerson(row);
    });
  });

  // PATCH /externals/:personId: name, initials, role, office, e-mail and the active flag; `deactivate` when it clears
  // the active flag, otherwise `update`.
  defineRoute(app, routes.externalUpdate, async (request) => {
    const auth = requireAdmin(request);
    const { personId } = request.params;
    return withTransaction(app.db, async (tx) => {
      const current = await peopleRepo.lockById(tx, auth.practiceId, personId, "external");
      if (!current) throw problem(404, PROBLEM_CODES.notFound);
      const { set, fields } = buildExternalPatch(current, request.body);
      if (fields.length === 0) return toPerson(current);
      const updated = await peopleRepo.update(tx, auth.practiceId, personId, set);
      await app.audit.record(
        tx,
        auditEntryFor(request, {
          action: set.active === false ? "deactivate" : "update",
          entityType: "person",
          entityId: personId,
          meta: { fields },
        }),
      );
      return toPerson(updated);
    });
  });
}

/** Field names of an invited user that carry a value (never the values). */
function invitedFields(row: PersonRow): string[] {
  const fields = ["fullName", "initials", "email", "defaultRateCents", "isAdmin"];
  if (row.roleTitle !== null) fields.push("roleTitle");
  if (row.office !== null) fields.push("office");
  return fields;
}

/** Field names of a new external associate that carry a value. */
function externalFields(row: PersonRow): string[] {
  const fields = ["fullName", "initials"];
  if (row.roleTitle !== null) fields.push("roleTitle");
  if (row.office !== null) fields.push("office");
  if (row.email !== null) fields.push("email");
  return fields;
}
