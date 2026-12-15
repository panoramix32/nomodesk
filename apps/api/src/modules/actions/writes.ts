// Writing steps (SPEC §4.4, §4.6, §4.11, §6.1): a standalone step is created, edited and deleted; the open steps of a
// chain are replaced in one request under the chain's version. Every function runs inside the caller's transaction and
// returns what the route needs for its audit row; the route records it in the same transaction.
//
// Lock order (the same for every write on a matter in this module, in matters-write and in the events module's create):
//   1. the matter row, `for share` (`eventsRepo.lockMatterShared`): archiving, reopening, editing the matter and setting
//      its named dates take it `for update` (matters-write), so nothing is written to a matter while it changes state;
//   2. the chain row, `for update`, when the step belongs to a chain: chain edits and edits of one of its steps queue;
//   3. the step rows, `for update`.
// A transaction never takes an earlier lock after a later one, so these writes cannot deadlock with each other.
import { PROBLEM_CODES, type Chain, type routes, type Step } from "@nomodesk/shared";
import type { Tx } from "../../db/client.js";
import { problem } from "../../lib/problem.js";
import type { RouteRequest } from "../../lib/route.js";
import type { AuthContext } from "../../lib/types.js";
import { eventsRepo } from "../events/repo.js";
import { mattersRepo, type MatterRow } from "../matters/repo.js";
import { toStep } from "../matters/service.js";
import { peopleRepo, type PersonRow } from "../people/repo.js";
import { actionsRepo, chainsRepo, toChain, type ActionRow } from "./repo.js";
import { buildStepPatch, fieldError, planChainReplace, STEP_PROBLEMS, textOrNull, type ChainStepState } from "./service.js";

type CreateBody = RouteRequest<typeof routes.actionCreate>["body"];
type UpdateBody = RouteRequest<typeof routes.actionUpdate>["body"];
type ReplaceBody = RouteRequest<typeof routes.chainReplaceSteps>["body"];

/** The matter, active, with its row share-locked until the transaction ends: 404 / 409 `matter.archived`. */
export async function activeMatterShared(tx: Tx, practiceId: string, matterId: string): Promise<MatterRow> {
  await eventsRepo.lockMatterShared(tx, practiceId, matterId);
  return mattersRepo.assertActive(tx, practiceId, matterId);
}

/** An active person of the practice (user or external associate), or a 400 naming `path`. */
export async function activePerson(tx: Tx, practiceId: string, personId: string, path: string): Promise<PersonRow> {
  const person = await peopleRepo.getById(tx, practiceId, personId);
  if (!person || !person.active) throw fieldError(path, STEP_PROBLEMS.personUnknown);
  return person;
}

/** The step (unlocked) and its matter, active and share-locked: 404 for a step outside the practice. */
async function stepOnActiveMatter(tx: Tx, practiceId: string, actionId: string): Promise<{ action: ActionRow; matter: MatterRow }> {
  const action = await actionsRepo.getById(tx, practiceId, actionId);
  if (!action) throw problem(404, PROBLEM_CODES.notFound);
  const matter = await activeMatterShared(tx, practiceId, action.matterId);
  return { action, matter };
}

export interface StepWrite {
  step: Step;
  matter: MatterRow;
}

/** "Προσθήκη βήματος": a standalone open step with a manual date. */
export async function createStep(tx: Tx, auth: AuthContext, matterId: string, input: CreateBody): Promise<StepWrite> {
  const matter = await activeMatterShared(tx, auth.practiceId, matterId);
  await activePerson(tx, auth.practiceId, input.ownerPersonId, "ownerPersonId");
  const step = await actionsRepo.create(tx, {
    practiceId: auth.practiceId,
    matterId: matter.id,
    title: input.title.trim(),
    howNote: textOrNull(input.howNote),
    ownerPersonId: input.ownerPersonId,
    dueOn: input.dueOn,
    isDeadline: input.isDeadline,
    dueSource: "manual",
    createdBy: auth.personId,
  });
  return { step, matter };
}

export interface StepUpdate extends StepWrite {
  /** Field names that changed; empty when the request changed nothing (no write, no audit row). */
  fields: string[];
}

/**
 * Edit of one step (open, standalone or in a chain). A completed step is not edited (409 `action.done`). An edit of a
 * chain step raises the chain's version, so a chain edit drafted before it answers 409 `chain.stale` instead of
 * silently overwriting it.
 */
export async function updateStep(tx: Tx, auth: AuthContext, actionId: string, input: UpdateBody): Promise<StepUpdate> {
  const { action, matter } = await stepOnActiveMatter(tx, auth.practiceId, actionId);
  if (action.chainId !== null) {
    const chain = await chainsRepo.lockForWrite(tx, auth.practiceId, matter.id, action.chainId);
    if (!chain) throw problem(404, PROBLEM_CODES.notFound);
  }
  const current = await actionsRepo.getById(tx, auth.practiceId, actionId, { lock: "update" });
  if (!current) throw problem(404, PROBLEM_CODES.notFound);
  if (current.status !== "open") throw problem(409, PROBLEM_CODES.actionDone);

  const { patch, fields } = buildStepPatch(current, input);
  if (patch.ownerPersonId !== undefined) await activePerson(tx, auth.practiceId, patch.ownerPersonId, "ownerPersonId");
  if (fields.length === 0) return { step: toStep(current), matter, fields };

  const updated = await actionsRepo.update(tx, auth.practiceId, actionId, patch);
  if (!updated) throw problem(404, PROBLEM_CODES.notFound);
  if (current.chainId !== null) await chainsRepo.bumpVersion(tx, auth.practiceId, current.chainId);
  return { step: toStep(updated), matter, fields };
}

/** Delete of a standalone step; a step of a chain is removed only by a chain edit (409 `action.in-chain`). */
export async function deleteStep(tx: Tx, auth: AuthContext, actionId: string): Promise<{ matter: MatterRow }> {
  const { matter } = await stepOnActiveMatter(tx, auth.practiceId, actionId);
  const current = await actionsRepo.getById(tx, auth.practiceId, actionId, { lock: "update" });
  if (!current) throw problem(404, PROBLEM_CODES.notFound);
  if (current.chainId !== null) throw problem(409, PROBLEM_CODES.chainStepDelete);
  if ((await actionsRepo.deleteMany(tx, auth.practiceId, [actionId])) !== 1) throw problem(404, PROBLEM_CODES.notFound);
  return { matter };
}

export interface ChainReplaced {
  chain: Chain;
  matter: MatterRow;
  added: number;
  removed: number;
}

/**
 * "Τέλος επεξεργασίας" (SPEC §4.4, §4.11): the whole list of open steps of one chain under its version. The chain row
 * is locked before the version is compared, so of two edits sent with the same version one is applied and the other
 * answers 409 `chain.stale`; neither sees half of the other. Done steps keep their positions and are never named.
 */
export async function replaceChainSteps(
  tx: Tx,
  auth: AuthContext,
  matterId: string,
  chainId: string,
  input: ReplaceBody,
): Promise<ChainReplaced> {
  const matter = await activeMatterShared(tx, auth.practiceId, matterId);
  const chain = await chainsRepo.lockForWrite(tx, auth.practiceId, matter.id, chainId);
  if (!chain) throw problem(404, PROBLEM_CODES.notFound);
  if (chain.version !== input.version) throw problem(409, PROBLEM_CODES.chainStale);

  const existing = await chainsRepo.listSteps(tx, auth.practiceId, chain.matterId, chain.id, { lock: true });
  const plan = planChainReplace(existing as ChainStepState[], input.steps);
  for (const owner of plan.ownersToCheck) {
    await activePerson(tx, auth.practiceId, owner.personId, `steps.${owner.index}.ownerPersonId`);
  }

  await actionsRepo.deleteMany(tx, auth.practiceId, plan.deletes);
  for (const update of plan.updates) {
    if (Object.keys(update.patch).length === 0) continue;
    await actionsRepo.update(tx, auth.practiceId, update.id, update.patch);
  }
  await actionsRepo.createMany(
    tx,
    plan.inserts.map((step) => ({
      practiceId: auth.practiceId,
      // A chain's steps always live on the chain's matter (chain length correlates on matter_id).
      matterId: chain.matterId,
      chainId: chain.id,
      position: step.position,
      title: step.title,
      howNote: step.howNote,
      ownerPersonId: step.ownerPersonId,
      dueOn: step.dueOn,
      isDeadline: step.isDeadline,
      dueSource: "manual" as const,
      createdBy: auth.personId,
    })),
  );
  const version = await chainsRepo.bumpVersion(tx, auth.practiceId, chain.id);
  const steps = await chainsRepo.listSteps(tx, auth.practiceId, chain.matterId, chain.id);
  return {
    chain: toChain({ ...chain, version }, steps),
    matter,
    added: plan.inserts.length,
    removed: plan.deletes.length,
  };
}
