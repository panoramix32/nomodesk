// The client card, composed from the repos (four queries whatever the number of matters) and shaped by the service.
import type { ClientCardResponse } from "@nomodesk/shared";
import type { Db, Tx } from "../../db/client.js";
import { mattersRepo } from "../matters/repo.js";
import { clientsRepo } from "./repo.js";
import { buildClientCard } from "./service.js";

/** The client card for the business date the route handler read from the clock, or null when the client is not in the practice. */
export async function loadClientCard(
  db: Db | Tx,
  practiceId: string,
  clientId: string,
  businessDate: string,
): Promise<ClientCardResponse | null> {
  const client = await clientsRepo.getById(db, practiceId, clientId);
  if (!client) return null;
  const [matters, lastEvents, nextSteps] = await Promise.all([
    mattersRepo.listForClient(db, practiceId, clientId),
    mattersRepo.lastEvents(db, practiceId, { clientId }),
    mattersRepo.nextSteps(db, practiceId, { clientId, activeOnly: true }),
  ]);
  return buildClientCard({ businessDate, client, matters, lastEvents, nextSteps });
}
