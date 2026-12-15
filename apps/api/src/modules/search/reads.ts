// The lookup, composed from the repos: four or five statements whatever the number of clients and matters (the search
// itself, then the counts, the next steps of the matters kept and the next step of each client kept).
import type { LookupResponse } from "@nomodesk/shared";
import type { Db, Tx } from "../../db/client.js";
import { mattersRepo } from "../matters/repo.js";
import { searchRepo } from "./repo.js";
import { buildLookup } from "./service.js";
import { searchQuery } from "./text.js";

/**
 * The lookup of a typed text, or the "recent" lists when the text has no searchable character (empty or blank). The
 * business date is read once by the route handler from the business clock and passed in (SPEC §2.5).
 */
export async function loadLookup(db: Db | Tx, practiceId: string, text: string, businessDate: string): Promise<LookupResponse> {
  const query = searchQuery(text);
  const mode = query === "" ? "recent" : "search";
  const [clients, matters] =
    mode === "search"
      ? await Promise.all([searchRepo.searchClients(db, practiceId, query), searchRepo.searchMatters(db, practiceId, query)])
      : await Promise.all([searchRepo.recentClients(db, practiceId), searchRepo.dueMatters(db, practiceId, businessDate)]);
  const clientIds = clients.map((c) => c.id);
  const activeMatterIds = matters.filter((m) => m.status === "active").map((m) => m.id);
  const [counts, nextSteps, clientSteps] = await Promise.all([
    searchRepo.matterCounts(db, practiceId, clientIds),
    mattersRepo.nextSteps(db, practiceId, { matterIds: activeMatterIds }),
    mattersRepo.clientNextSteps(db, practiceId, clientIds),
  ]);
  return buildLookup({ businessDate, mode, clients, counts, matters, nextSteps, clientSteps });
}
