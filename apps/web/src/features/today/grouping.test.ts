import type { TodayAction } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { groupSteps } from "./grouping";

function step(id: string, owner: string, matter: string): TodayAction {
  return {
    id,
    ownerPersonId: owner,
    ownerName: `Owner ${owner}`,
    matterId: matter,
    matterCode: `F-${matter}`,
    clientId: `client-${matter}`,
    clientName: `Client ${matter}`,
    clientShortName: null,
  } as unknown as TodayAction;
}

const STEPS = [step("1", "b", "m1"), step("2", "a", "m2"), step("3", "b", "m2"), step("4", "c", "m1")];

describe("groupSteps", () => {
  it("groups by owner with the signed-in person first and the others in order of appearance", () => {
    const groups = groupSteps(STEPS, "owner", "a");
    expect(groups.map((g) => g.key)).toEqual(["a", "b", "c"]);
    expect(groups[1]?.actions.map((s) => s.id)).toEqual(["1", "3"]);
    expect(groups[0]?.head).toEqual({ type: "owner", name: "Owner a" });
  });

  it("keeps the order of appearance when the signed-in person is not known or has no step", () => {
    expect(groupSteps(STEPS, "owner").map((g) => g.key)).toEqual(["b", "a", "c"]);
    expect(groupSteps(STEPS, "owner", "z").map((g) => g.key)).toEqual(["b", "a", "c"]);
  });

  it("groups by matter with the matter and client in the heading", () => {
    const groups = groupSteps(STEPS, "matter", "a");
    expect(groups.map((g) => g.key)).toEqual(["m1", "m2"]);
    expect(groups[0]?.head).toMatchObject({ type: "matter", code: "F-m1", clientName: "Client m1" });
  });

  it("returns one flat group without a heading for the list and nothing for no steps", () => {
    const groups = groupSteps(STEPS, "list");
    expect(groups).toHaveLength(1);
    expect(groups[0]?.head).toBeNull();
    expect(groups[0]?.actions).toHaveLength(4);
    expect(groupSteps([], "list")).toEqual([]);
    expect(groupSteps([], "owner")).toEqual([]);
  });
});
