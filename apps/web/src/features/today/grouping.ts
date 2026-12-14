// Grouping of the step rows of a Σήμερα section: by owner (the signed-in person's group first), by matter, or flat.
import type { TodayAction } from "@nomodesk/shared";

export type GroupMode = "owner" | "matter" | "list";

export type GroupHead =
  | { type: "owner"; name: string }
  | { type: "matter"; matterId: string; code: string; clientId: string; clientName: string; clientShortName: string | null };

export interface StepGroup {
  key: string;
  /** Null for the flat list: no heading. */
  head: GroupHead | null;
  actions: TodayAction[];
}

export function groupSteps(actions: readonly TodayAction[], mode: GroupMode, myPersonId?: string): StepGroup[] {
  if (mode === "list") return actions.length ? [{ key: "all", head: null, actions: [...actions] }] : [];

  const groups = new Map<string, StepGroup>();
  for (const action of actions) {
    const key = mode === "owner" ? action.ownerPersonId : action.matterId;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        head:
          mode === "owner"
            ? { type: "owner", name: action.ownerName }
            : {
                type: "matter",
                matterId: action.matterId,
                code: action.matterCode,
                clientId: action.clientId,
                clientName: action.clientName,
                clientShortName: action.clientShortName,
              },
        actions: [],
      };
      groups.set(key, group);
    }
    group.actions.push(action);
  }

  const ordered = [...groups.values()];
  if (mode === "owner" && myPersonId) {
    return [...ordered.filter((g) => g.key === myPersonId), ...ordered.filter((g) => g.key !== myPersonId)];
  }
  return ordered;
}
