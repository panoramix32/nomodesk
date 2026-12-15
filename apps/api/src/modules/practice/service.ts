// The practice summary, framework-free (SPEC §4.11, §5.3, S-WEB-2): shapes the one row of the repo into the answer of
// `GET /practice/summary`.
import type { PracticeSummaryResponse } from "@nomodesk/shared";
import type { PracticeSummaryRow } from "./repo.js";

export function toPracticeSummary(row: PracticeSummaryRow): PracticeSummaryResponse {
  return {
    practice: { id: row.id, name: row.name, timezone: row.timezone },
    counts: {
      categories: row.categories,
      templates: row.templates,
      matters: row.matters,
      clients: row.clients,
      activeMatters: row.activeMatters,
      archivedMatters: row.archivedMatters,
    },
    categoryNames: [...row.categoryNames],
    templateNames: [...row.templateNames],
  };
}
