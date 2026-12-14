// The matter read models, composed from the repo (fixed query counts) and shaped by the service: the register is five
// queries and the matter page seven, whatever the number of matters, steps or entries.
import { PROBLEM_CODES, type MatterPageResponse, type RegisterResponse } from "@nomodesk/shared";
import type { Db, Tx } from "../../db/client.js";
import { problem } from "../../lib/problem.js";
import { taxonomyRepo } from "../taxonomy/repo.js";
import { mattersRepo } from "./repo.js";
import { buildMatterPage, buildRegister, byMatter } from "./service.js";

export async function loadRegister(
  db: Db | Tx,
  practiceId: string,
  query: { groupBy: "client" | "category"; categoryId?: string | undefined },
): Promise<RegisterResponse> {
  const [matters, clients, categories, lastEventOn, nextSteps] = await Promise.all([
    mattersRepo.listActiveForRegister(db, practiceId),
    mattersRepo.listClientsWithCounts(db, practiceId),
    taxonomyRepo.listCategories(db, practiceId, { includeArchived: true }),
    mattersRepo.lastEventDates(db, practiceId, { activeOnly: true }),
    mattersRepo.nextSteps(db, practiceId, { activeOnly: true }),
  ]);
  const categoryId = query.categoryId ?? null;
  // A category of another practice (or no category at all) is not found, rather than an empty register.
  if (categoryId !== null && !categories.some((c) => c.id === categoryId)) throw problem(404, PROBLEM_CODES.notFound);
  return buildRegister({
    groupBy: query.groupBy,
    categoryId,
    matters,
    clients,
    categories,
    lastEventOn,
    nextSteps: byMatter(nextSteps),
  });
}

/** The matter page, or null when the matter is not in the practice. */
export async function loadMatterPage(
  db: Db | Tx,
  practiceId: string,
  matterId: string,
): Promise<MatterPageResponse | null> {
  const header = await mattersRepo.getPageHeader(db, practiceId, matterId);
  if (!header) return null;
  const { matter } = header;
  const [people, anchorDates, chains, steps, time] = await Promise.all([
    mattersRepo.listPeople(db, practiceId, matterId, matter.leadPersonId),
    mattersRepo.listAnchorDates(db, practiceId, matterId, matter.templateId),
    mattersRepo.listChains(db, practiceId, matterId),
    mattersRepo.listSteps(db, practiceId, matterId),
    mattersRepo.timeTotals(db, practiceId, matterId),
  ]);
  return buildMatterPage({ header, people, anchorDates, chains, steps, time });
}
