// The lookup read model, framework-free (SPEC §4.7, §5.3): the shape of the answer from the rows the repo found.
import type { LookupClient, LookupMatter, LookupResponse } from "@nomodesk/shared";
import { toStepSummary, type StepSummaryRow } from "../matters/service.js";
import type { LookupClientRow, LookupMatterRow, MatterCountRow } from "./repo.js";

export interface LookupInput {
  /** The Athens civil date of the business clock, read once by the route handler. */
  businessDate: string;
  mode: LookupResponse["mode"];
  clients: readonly LookupClientRow[];
  counts: readonly MatterCountRow[];
  matters: readonly LookupMatterRow[];
  /** The next step of the matters shown (active matters only). */
  nextSteps: readonly StepSummaryRow[];
}

export function buildLookup(input: LookupInput): LookupResponse {
  const countsByClient = new Map(input.counts.map((c) => [c.clientId, c]));
  const stepByMatter = new Map(input.nextSteps.map((s) => [s.matterId, s]));

  const clients: LookupClient[] = input.clients.map((c) => ({
    id: c.id,
    name: c.name,
    shortName: c.shortName,
    city: c.city,
    activeMatterCount: countsByClient.get(c.id)?.activeCount ?? 0,
    archivedMatterCount: countsByClient.get(c.id)?.archivedCount ?? 0,
    // placeholder until T-35 fills it (AC-LOOKUP-10)
    nextStep: null,
  }));

  const matters: LookupMatter[] = input.matters.map((m) => {
    const step = m.status === "active" ? stepByMatter.get(m.id) : undefined;
    return {
      id: m.id,
      code: m.code,
      title: m.title,
      status: m.status,
      clientId: m.clientId,
      clientName: m.clientName,
      clientShortName: m.clientShortName,
      categoryName: m.categoryName,
      openedOn: m.openedOn,
      nextStep: step ? toStepSummary(step) : null,
    };
  });

  return { businessDate: input.businessDate, mode: input.mode, clients, matters };
}
