// The lookup, composed from the repo: two to four statements whatever the number of clients and matters (the search
// itself, then counts and next steps for the rows kept).
import type { LookupResponse } from "@nomodesk/shared";
import type { Db, Tx } from "../../db/client.js";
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
  const [counts, nextSteps] = await Promise.all([
    searchRepo.matterCounts(db, practiceId, clients.map((c) => c.id)),
    searchRepo.nextSteps(db, practiceId, matters.filter((m) => m.status === "active").map((m) => m.id)),
  ]);
  return buildLookup({ businessDate, mode, clients, counts, matters, nextSteps });
}
