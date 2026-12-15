// Writing matters (SPEC §4.4, §4.5, §4.6, §6.1): open from a template, edit, archive, reopen and named dates. Every
// function runs inside the caller's transaction and returns what the route needs for its audit row; the route records
// it in the same transaction, so a failing audit insert rolls everything back (matter, chain, steps, counter).
//
// Locks. Opening share-locks the client row first (a client deletion takes it `for update` first), then locks the
// year's counter row (`allocateSeq`) after every check, so that lock is held only for the inserts. Edit, archive,
// reopen and named dates lock the matter row `for update` first; every write on a matter's content (events, steps,
// chain edits, quick time) share-locks that row first, so these wait for each other and none slips between "is it
// active" and its write. Order: matter row, then chain row, then step rows; never the reverse.
import {
  formatMatterCode,
  instantiateTemplate,
  normalizeGreek,
  PROBLEM_CODES,
  type Chain,
  type Matter,
  type MatterPageResponse,
  type routes,
} from "@nomodesk/shared";
import type { Tx } from "../../db/client.js";
import { problem } from "../../lib/problem.js";
import type { RouteRequest } from "../../lib/route.js";
import type { AuthContext } from "../../lib/types.js";
import { actionsRepo, chainsRepo, toChain } from "../actions/repo.js";
import { fieldError, textOrNull } from "../actions/service.js";
import { activePerson } from "../actions/writes.js";
import type { MatterRow } from "../matters/repo.js";
import { loadMatterPage } from "../matters/reads.js";
import { peopleRepo, type PersonRow } from "../people/repo.js";
import { taxonomyRepo } from "../taxonomy/repo.js";
import { mattersWriteRepo } from "./repo.js";
import {
  anchorRecompute,
  buildMatterPatch,
  codeYear,
  distinctIds,
  openingAnchorRows,
  openingPeople,
  sameIds,
} from "./service.js";

type OpenBody = RouteRequest<typeof routes.matterOpen>["body"];
type UpdateBody = RouteRequest<typeof routes.matterUpdate>["body"];
type AnchorBody = RouteRequest<typeof routes.matterAnchorDates>["body"];

/** The contract shape of a matter row. */
export function toMatter(row: MatterRow): Matter {
  return {
    id: row.id,
    code: row.code,
    year: row.year,
    seq: row.seq,
    clientId: row.clientId,
    categoryId: row.categoryId,
    templateId: row.templateId,
    title: row.title,
    status: row.status,
    leadPersonId: row.leadPersonId,
    counterparty: row.counterparty,
    dropboxRef: row.dropboxRef,
    rateCents: row.rateCents,
    openedOn: row.openedOn,
    closedOn: row.closedOn,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The lead: an active user of the practice (an external associate never leads a matter). */
async function activeLead(tx: Tx, practiceId: string, personId: string): Promise<PersonRow> {
  const lead = await activePerson(tx, practiceId, personId, "leadPersonId");
  if (lead.kind !== "user") throw fieldError("leadPersonId", PROBLEM_CODES.personNotUser);
  return lead;
}

/** A category of the practice that takes new matters: 404 outside the practice, 400 when archived. */
async function usableCategory(tx: Tx, practiceId: string, categoryId: string): Promise<void> {
  const category = await taxonomyRepo.getCategory(tx, practiceId, categoryId);
  if (!category) throw problem(404, PROBLEM_CODES.notFound);
  if (category.archived) throw fieldError("categoryId", PROBLEM_CODES.categoryArchived);
}

/** The page of a matter just written, read in the same transaction. */
async function pageOf(tx: Tx, practiceId: string, matterId: string): Promise<MatterPageResponse> {
  const page = await loadMatterPage(tx, practiceId, matterId);
  if (!page) throw problem(404, PROBLEM_CODES.notFound);
  return page;
}

/** The matter locked `for update`, active: 404 outside the practice, 409 `matter.archived`. */
async function lockActive(tx: Tx, practiceId: string, matterId: string): Promise<MatterRow> {
  const matter = await mattersWriteRepo.lockForUpdate(tx, practiceId, matterId);
  if (!matter) throw problem(404, PROBLEM_CODES.notFound);
  if (matter.status !== "active") throw problem(409, PROBLEM_CODES.matterArchived);
  return matter;
}

/** `GET /matters/next-code`: the code the next matter of the business year would get; reserves nothing. */
export async function nextCode(tx: Tx, practiceId: string, today: string) {
  const year = codeYear(today);
  const seq = await mattersWriteRepo.peekSeq(tx, practiceId, year);
  return { code: formatMatterCode(year, seq), year, seq };
}

export interface OpenedMatter {
  matter: Matter;
  chain: Chain | null;
}

/**
 * `POST /matters` (SPEC §4.4, §4.5): the matter, its people, its named dates, the chain of its template with the
 * steps the server computes, and its code, in one transaction. The `steps` member of the request (accepted and ignored,
 * the one exception to the strict schema, SPEC §4.4) is never read: only the named members below reach the inserts.
 */
export async function openMatter(tx: Tx, auth: AuthContext, input: OpenBody, today: string): Promise<OpenedMatter> {
  const { practiceId } = auth;
  // The client row first, share-locked: the first lock of the open, so a client deletion (client `for update` first)
  // and this open queue on that row instead of the deletion failing on the new matter (ON DELETE RESTRICT).
  const client = await mattersWriteRepo.lockClientShared(tx, practiceId, input.clientId);
  if (!client) throw problem(404, PROBLEM_CODES.notFound);
  await usableCategory(tx, practiceId, input.categoryId);
  const template = input.templateId ? await taxonomyRepo.getTemplate(tx, practiceId, input.templateId) : null;
  if (template) {
    if (template.archived) throw fieldError("templateId", PROBLEM_CODES.templateArchived);
    if (template.categoryId !== input.categoryId) throw fieldError("templateId", PROBLEM_CODES.templateCategoryMismatch);
  }
  await activeLead(tx, practiceId, input.leadPersonId);
  const peopleIds = distinctIds(input.peopleIds ?? []);
  for (const [index, personId] of peopleIds.entries()) {
    await activePerson(tx, practiceId, personId, `peopleIds.${index}`);
  }

  const anchorDates = input.anchorDates ?? {};
  const steps = template
    ? instantiateTemplate(template, { openedOn: today, leadPersonId: input.leadPersonId, anchorDates })
    : [];

  // Every check is done: take the number now, so the counter row stays locked only for the inserts.
  const year = codeYear(today);
  const seq = await mattersWriteRepo.allocateSeq(tx, practiceId, year);
  const title = input.title.trim();
  const matter = await mattersWriteRepo.insert(tx, {
    practiceId,
    clientId: client.id,
    code: formatMatterCode(year, seq),
    year,
    seq,
    categoryId: input.categoryId,
    templateId: template?.id ?? null,
    title,
    titleSearch: normalizeGreek(title),
    leadPersonId: input.leadPersonId,
    counterparty: textOrNull(input.counterparty),
    dropboxRef: textOrNull(input.dropboxRef),
    openedOn: today,
    createdBy: auth.personId,
  });
  await mattersWriteRepo.addPeople(
    tx,
    practiceId,
    matter.id,
    openingPeople(input.leadPersonId, steps.map((s) => s.ownerPersonId), peopleIds),
  );
  await mattersWriteRepo.insertAnchorDates(
    tx,
    practiceId,
    matter.id,
    openingAnchorRows((template?.anchors ?? []).map((a) => a.label), anchorDates),
  );

  if (!template) return { matter: toMatter(matter), chain: null };
  const chain = await chainsRepo.insert(tx, { practiceId, matterId: matter.id, name: template.name, templateId: template.id });
  const rows = await actionsRepo.createMany(
    tx,
    steps.map((step) => ({
      practiceId,
      // The chain's matter: every step of a chain lives on the chain's matter.
      matterId: chain.matterId,
      chainId: chain.id,
      position: step.position,
      title: step.title,
      howNote: step.howNote,
      ownerPersonId: step.ownerPersonId,
      dueOn: step.dueOn,
      isDeadline: step.isDeadline,
      dueSource: step.dueSource,
      anchorLabel: step.anchorLabel,
      offsetValue: step.offsetValue,
      offsetUnit: step.offsetUnit,
      createdBy: auth.personId,
    })),
  );
  rows.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  return { matter: toMatter(matter), chain: toChain(chain, rows) };
}

export interface MatterChange {
  page: MatterPageResponse;
  matter: MatterRow;
  /** Field names that changed; empty = nothing was written (no audit row). */
  fields: string[];
}

/**
 * `PATCH /matters/:id`. A rate is the admin's to set (SPEC §6.1, §4.3): a non-admin sending `rateCents` gets 403 before
 * anything is read. A new rate prices only entries created after it; existing entries keep their snapshot. A people
 * list must keep the lead (400 `peopleIds` otherwise); people already on the matter may stay even when inactive, a
 * person added must be active.
 */
export async function updateMatter(tx: Tx, auth: AuthContext, matterId: string, input: UpdateBody): Promise<MatterChange> {
  if (input.rateCents !== undefined && !auth.isAdmin) throw problem(403, PROBLEM_CODES.forbidden);
  const { practiceId } = auth;
  const current = await lockActive(tx, practiceId, matterId);
  const { patch, fields } = buildMatterPatch(current, input);

  if (patch.categoryId !== undefined) await usableCategory(tx, practiceId, patch.categoryId);
  if (patch.leadPersonId !== undefined) await activeLead(tx, practiceId, patch.leadPersonId);
  const leadId = patch.leadPersonId ?? current.leadPersonId;

  const listed = await mattersWriteRepo.listPeopleIds(tx, practiceId, matterId);
  let people: string[] | null = null;
  if (input.peopleIds !== undefined) {
    const wanted = distinctIds(input.peopleIds);
    if (!wanted.includes(leadId)) throw fieldError("peopleIds", PROBLEM_CODES.matterLeadRequired);
    for (const [index, personId] of wanted.entries()) {
      if (listed.includes(personId) || personId === current.leadPersonId) {
        if (!(await peopleRepo.getById(tx, practiceId, personId))) throw fieldError(`peopleIds.${index}`, PROBLEM_CODES.personUnknown);
      } else {
        await activePerson(tx, practiceId, personId, `peopleIds.${index}`);
      }
    }
    if (!sameIds(wanted, listed)) people = wanted;
  } else if (patch.leadPersonId !== undefined && !listed.includes(leadId)) {
    // A new lead joins the matter's people; nobody is removed.
    people = [...listed, leadId];
  }

  if (people !== null) {
    await mattersWriteRepo.replacePeople(tx, practiceId, matterId, people);
    fields.push("peopleIds");
  }
  if (Object.keys(patch).length > 0) {
    await mattersWriteRepo.update(tx, practiceId, matterId, {
      ...patch,
      ...(patch.title !== undefined ? { titleSearch: normalizeGreek(patch.title) } : {}),
    });
  }
  return { page: await pageOf(tx, practiceId, matterId), matter: current, fields };
}

/** Archive (SPEC §4.6): only without open steps (409 `matter.has-open-steps`); `closed_on` is the business date. */
export async function archiveMatter(tx: Tx, auth: AuthContext, matterId: string, today: string): Promise<MatterChange> {
  const current = await lockActive(tx, auth.practiceId, matterId);
  if ((await mattersWriteRepo.countOpenSteps(tx, auth.practiceId, matterId)) > 0) {
    throw problem(409, PROBLEM_CODES.matterHasOpenSteps);
  }
  await mattersWriteRepo.update(tx, auth.practiceId, matterId, { status: "archived", closedOn: today });
  return { page: await pageOf(tx, auth.practiceId, matterId), matter: current, fields: ["status", "closedOn"] };
}

/** Reopen: an archived matter becomes active and loses its closing date. Reopening an active matter changes nothing. */
export async function reopenMatter(tx: Tx, auth: AuthContext, matterId: string): Promise<MatterChange> {
  const current = await mattersWriteRepo.lockForUpdate(tx, auth.practiceId, matterId);
  if (!current) throw problem(404, PROBLEM_CODES.notFound);
  if (current.status === "active") return { page: await pageOf(tx, auth.practiceId, matterId), matter: current, fields: [] };
  await mattersWriteRepo.update(tx, auth.practiceId, matterId, { status: "active", closedOn: null });
  return { page: await pageOf(tx, auth.practiceId, matterId), matter: current, fields: ["status", "closedOn"] };
}

export interface AnchorChange extends MatterChange {
  /** Named dates set or changed. */
  dates: number;
  /** Steps that got a recomputed date. */
  steps: number;
}

/**
 * `PUT /matters/:id/anchor-dates` (SPEC §4.4): sets or corrects named dates. Open steps anchored to a date sent whose
 * `due_source` is still `template` are recomputed from it (an emptied date leaves them without a date); steps dated by
 * hand and completed steps keep theirs.
 */
export async function setAnchorDates(tx: Tx, auth: AuthContext, matterId: string, input: AnchorBody): Promise<AnchorChange> {
  const { practiceId } = auth;
  const current = await lockActive(tx, practiceId, matterId);
  const stored = await mattersWriteRepo.anchorDatesOf(tx, practiceId, matterId);
  let dates = 0;
  for (const [label, valueOn] of Object.entries(input.anchorDates)) {
    if (stored.has(label) && stored.get(label) === valueOn) continue;
    await mattersWriteRepo.upsertAnchorDate(tx, practiceId, matterId, label, valueOn);
    dates += 1;
  }
  // Lock order matter → chains → steps. A chain whose steps get new dates is raised a version, so a chain edit
  // drafted before answers 409 chain.stale instead of writing the old dates back.
  await chainsRepo.lockForMatter(tx, practiceId, matterId);
  const candidates = await mattersWriteRepo.lockAnchoredSteps(tx, practiceId, matterId, Object.keys(input.anchorDates));
  const moves = anchorRecompute(candidates, input.anchorDates);
  for (const move of moves) await mattersWriteRepo.setStepDue(tx, practiceId, matterId, move.id, move.dueOn);
  const movedChains = distinctIds(
    candidates.filter((c) => c.chainId !== null && moves.some((m) => m.id === c.id)).map((c) => c.chainId as string),
  );
  for (const chainId of movedChains.sort()) await chainsRepo.bumpVersion(tx, practiceId, chainId);
  const fields = dates > 0 || moves.length > 0 ? ["anchorDates"] : [];
  return { page: await pageOf(tx, practiceId, matterId), matter: current, fields, dates, steps: moves.length };
}
