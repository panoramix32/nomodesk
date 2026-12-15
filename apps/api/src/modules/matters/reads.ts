// The matter read models, composed from the repo (fixed query counts) and shaped by the service: the register is six
// queries and the matter page six, whatever the number of matters, steps or entries. No function here reads a clock: the
// business date comes from the route handler (SPEC §2.5).
import { PROBLEM_CODES, type MatterPageResponse, type RegisterResponse } from "@nomodesk/shared";
import type { Db, Tx } from "../../db/client.js";
import { problem } from "../../lib/problem.js";
import { taxonomyRepo } from "../taxonomy/repo.js";
import { todayRepo } from "../today/repo.js";
import { mattersRepo } from "./repo.js";
import { buildMatterPage, buildRegister, byMatter } from "./service.js";

/**
 * The register (Φάκελοι) for the business date the route handler read from the clock: six queries, whatever the number
 * of matters (matters, clients, categories, last entries, next steps, due counts).
 */
export async function loadRegister(
  db: Db | Tx,
  practiceId: string,
  query: { groupBy: "client" | "category"; categoryId?: string | undefined },
  businessDate: string,
): Promise<RegisterResponse> {
  const [matters, clients, categories, lastEvents, nextSteps, dueCounts] = await Promise.all([
    mattersRepo.listActiveForRegister(db, practiceId),
    mattersRepo.listClientsWithCounts(db, practiceId),
    taxonomyRepo.listCategories(db, practiceId, { includeArchived: true }),
    mattersRepo.lastEventHeads(db, practiceId, { activeOnly: true }),
    mattersRepo.nextSteps(db, practiceId, { activeOnly: true }),
    todayRepo.dueCounts(db, practiceId, businessDate),
  ]);
  const categoryId = query.categoryId ?? null;
  // A category of another practice (or no category at all) is not found, rather than an empty register.
  if (categoryId !== null && !categories.some((c) => c.id === categoryId)) throw problem(404, PROBLEM_CODES.notFound);
  return buildRegister({
    groupBy: query.groupBy,
    categoryId,
    businessDate,
    dueCounts,
    matters,
    clients,
    categories,
    lastEvents: byMatter(lastEvents),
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
