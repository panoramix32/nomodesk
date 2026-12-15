// Writing the timeline (SPEC §4.3, §4.6, §6.1), framework-free: every function runs inside the caller's transaction and
// returns what the route needs to audit; the route records the audit rows in the same transaction.
//
// Concurrency. The matter row is share-locked before anything is written, so archiving the matter (an UPDATE of that
// row) cannot slip between the "is it active" check and the insert. An edit or a delete locks the entry row first
// (`for update`), so two edits (and the replacement of its links, which would otherwise interleave and exceed the limit
// of ten) and an edit against a delete run one after the other. "Mark this step done" is the conditional UPDATE of
// `actionsRepo.completeStep` (`where status = 'open'`): of two requests naming the same step one completes it, the other
// finds it done, answers 409 and rolls back its entry.
//
// Rate (SPEC §4.3). The snapshot is taken once, at creation, from the matter's rate or the author's default, whatever
// the entry's date (an entry dated last month still gets today's rate). An edit never re-prices: the rate changes only
// when an admin sends `rateCents`.
import { PROBLEM_CODES, type routes, type Step, type TimelineEvent } from "@nomodesk/shared";
import type { Tx } from "../../db/client.js";
import { problem } from "../../lib/problem.js";
import type { RouteRequest } from "../../lib/route.js";
import type { AuthContext } from "../../lib/types.js";
import { actionsRepo } from "../actions/repo.js";
import { mattersRepo, type MatterRow } from "../matters/repo.js";
import { peopleRepo, type PersonRow } from "../people/repo.js";
import { eventsRepo, resolveRateCents } from "./repo.js";
import {
  buildPatch,
  canModifyEvent,
  invalidField,
  minutesOf,
  toNewLinks,
  type LinkValue,
} from "./rules.js";

type CreateBody = RouteRequest<typeof routes.eventCreate>["body"];
type UpdateBody = RouteRequest<typeof routes.eventUpdate>["body"];

export interface CreatedEvent {
  event: TimelineEvent;
  nextStep: Step | null;
  completedStep: Step | null;
  matter: MatterRow;
}

export interface UpdatedEvent {
  event: TimelineEvent;
  matter: MatterRow;
  /** Field names that changed; empty when the request changed nothing (no write, no audit row). */
  fields: string[];
}

export interface DeletedEvent {
  matterId: string;
  clientId: string;
}

/** The context a delete hook receives besides the transaction and the id. */
export interface DeleteContext {
  matterId: string;
  clientId: string;
}

export interface DeleteHooks {
  /** Runs in the transaction after every check and before the row is removed (the route records the audit row here). */
  beforeDelete?: (tx: Tx, eventId: string, context: DeleteContext) => Promise<void>;
}

/** An active person of the practice, or a 400 naming `path`. */
async function activePerson(tx: Tx, practiceId: string, personId: string, path: string): Promise<PersonRow> {
  const person = await peopleRepo.getById(tx, practiceId, personId);
  if (!person || !person.active) throw invalidField(path, PROBLEM_CODES.personUnknown);
  return person;
}

/** The matter, active, with its row share-locked until the transaction ends: 404 / 409 `matter.archived`. */
async function activeMatter(tx: Tx, practiceId: string, matterId: string): Promise<MatterRow> {
  await eventsRepo.lockMatterShared(tx, practiceId, matterId);
  return mattersRepo.assertActive(tx, practiceId, matterId);
}

/** The composer: the entry, its links, an optional next step and an optional completion of a step, in one transaction. */
export async function createEvent(tx: Tx, auth: AuthContext, matterId: string, input: CreateBody): Promise<CreatedEvent> {
  const matter = await activeMatter(tx, auth.practiceId, matterId);

  const authorId = input.authorPersonId ?? auth.personId;
  const author = await activePerson(tx, auth.practiceId, authorId, "authorPersonId");
  if (author.kind === "external" && !(await eventsRepo.isOnMatter(tx, auth.practiceId, matter.id, author.id))) {
    throw invalidField("authorPersonId", "person.not-on-matter");
  }
  const external = author.kind === "external";

  if (input.nextStep) await activePerson(tx, auth.practiceId, input.nextStep.ownerPersonId, "nextStep.ownerPersonId");

  const startTime = input.startTime ?? null;
  const endTime = input.endTime ?? null;
  const rateCents = external ? 0 : await resolveRateCents(tx, matter.id, author.id, auth.practiceId);
  const inserted = await eventsRepo.insert(tx, {
    practiceId: auth.practiceId,
    matterId: matter.id,
    occurredOn: input.occurredOn,
    startTime,
    endTime,
    minutes: minutesOf(startTime, endTime),
    kind: input.kind,
    note: input.note,
    authorPersonId: author.id,
    billable: external ? false : input.billable,
    rateCents,
    source: "composer",
    createdBy: auth.personId,
  });
  await eventsRepo.insertLinks(tx, auth.practiceId, inserted.id, toNewLinks((input.links ?? []) as LinkValue[]));

  let completedStep: Step | null = null;
  if (input.completeActionId) {
    const step = await actionsRepo.getById(tx, auth.practiceId, input.completeActionId);
    if (!step) throw problem(404, PROBLEM_CODES.notFound);
    if (step.matterId !== matter.id) throw problem(409, PROBLEM_CODES.eventStepOtherMatter);
    if (step.status !== "open") throw problem(409, PROBLEM_CODES.actionDone);
    const result = await actionsRepo.completeStep(tx, auth.practiceId, step.id, auth.personId);
    // Lost the race for this step to a concurrent completion: the conditional UPDATE changed nothing.
    if (!result || !result.changed) throw problem(409, PROBLEM_CODES.actionDone);
    completedStep = result.step;
  }

  const nextStep = input.nextStep
    ? await actionsRepo.create(tx, {
        practiceId: auth.practiceId,
        matterId: matter.id,
        title: input.nextStep.title,
        howNote: input.nextStep.howNote ?? null,
        ownerPersonId: input.nextStep.ownerPersonId,
        dueOn: input.nextStep.dueOn,
        isDeadline: input.nextStep.isDeadline,
        createdBy: auth.personId,
      })
    : null;

  const event = await eventsRepo.getById(tx, auth.practiceId, inserted.id);
  if (!event) throw new Error("created event not readable");
  return { event, nextStep, completedStep, matter };
}

/** The error of a quick entry whose edited date meets another quick entry of the same step, author and day. */
function isQuickConflict(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    const e = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (e.code === "23505" && e.constraint === "events_quick_unique_idx") return true;
    current = e.cause;
  }
  return false;
}

/**
 * Edit by the creator or an admin (SPEC §6.1). Order of answers: 403 for a non-admin who sends a rate (before anything
 * is read), 404 for an entry outside the practice, 403 for another user's entry, 409 for an archived matter.
 */
export async function updateEvent(tx: Tx, auth: AuthContext, eventId: string, input: UpdateBody): Promise<UpdatedEvent> {
  if (input.rateCents !== undefined && !auth.isAdmin) throw problem(403, PROBLEM_CODES.forbidden);
  const event = await eventsRepo.lockForWrite(tx, auth.practiceId, eventId);
  if (!event) throw problem(404, PROBLEM_CODES.notFound);
  if (!canModifyEvent(auth, event)) throw problem(403, PROBLEM_CODES.forbidden);
  const matter = await activeMatter(tx, auth.practiceId, event.matterId);

  const author = await peopleRepo.getById(tx, auth.practiceId, event.authorPersonId);
  if (!author) throw problem(404, PROBLEM_CODES.notFound);
  const links = input.links === undefined ? undefined : toNewLinks(input.links as LinkValue[]);
  const { patch, fields } = buildPatch(event, { ...input, links: input.links as LinkValue[] | undefined }, author.kind === "external");

  if (fields.length > 0) {
    try {
      if (Object.keys(patch).length > 0) await eventsRepo.update(tx, auth.practiceId, eventId, patch);
      if (links !== undefined) await eventsRepo.replaceLinks(tx, auth.practiceId, eventId, links);
    } catch (error) {
      if (isQuickConflict(error)) throw problem(409, PROBLEM_CODES.eventQuickConflict);
      throw error;
    }
  }
  const updated = await eventsRepo.getById(tx, auth.practiceId, eventId);
  if (!updated) throw problem(404, PROBLEM_CODES.notFound);
  return { event: updated, matter, fields };
}

/**
 * Delete by the creator or an admin. `hooks.beforeDelete` runs after every check and before the row goes (the
 * attachments module removes its objects there through `app.eventDeleteHooks`); a failing hook fails the delete.
 */
export async function deleteEvent(tx: Tx, auth: AuthContext, eventId: string, hooks: DeleteHooks = {}): Promise<DeletedEvent> {
  const event = await eventsRepo.lockForWrite(tx, auth.practiceId, eventId);
  if (!event) throw problem(404, PROBLEM_CODES.notFound);
  if (!canModifyEvent(auth, event)) throw problem(403, PROBLEM_CODES.forbidden);
  const matter = await activeMatter(tx, auth.practiceId, event.matterId);
  const context = { matterId: matter.id, clientId: matter.clientId };
  if (hooks.beforeDelete) await hooks.beforeDelete(tx, eventId, context);
  if (!(await eventsRepo.delete(tx, auth.practiceId, eventId))) throw problem(404, PROBLEM_CODES.notFound);
  return context;
}

export const eventsService = { createEvent, updateEvent, deleteEvent };
