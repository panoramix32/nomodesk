import { TemplateSchema } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { assembleTemplates, toCategory } from "./service.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("template assembly", () => {
  it("attaches named dates by sort order and steps by position with their anchor label", () => {
    const [template, other] = assembleTemplates(
      [
        { id: id(1), categoryId: id(9), name: "Αποδοχή", sortOrder: 1, reviewedAt: new Date("2026-12-01T10:00:00Z"), reviewedBy: id(8), archived: false },
        { id: id(2), categoryId: id(9), name: "Κενό", sortOrder: 2, reviewedAt: null, reviewedBy: null, archived: false },
      ],
      [
        { id: id(21), templateId: id(1), label: "Β ημερομηνία", sortOrder: 2 },
        { id: id(20), templateId: id(1), label: "Α ημερομηνία", sortOrder: 1 },
        { id: id(22), templateId: id(3), label: "Άλλου προτύπου", sortOrder: 1 },
      ],
      [
        { id: id(31), templateId: id(1), position: 2, title: "Δεύτερο", howNote: null, anchorId: id(21), offsetValue: 6, offsetUnit: "months", ownerMode: "lead", ownerPersonId: null, isDeadline: true },
        { id: id(30), templateId: id(1), position: 1, title: "Πρώτο", howNote: "Πώς", anchorId: null, offsetValue: 3, offsetUnit: "days", ownerMode: "person", ownerPersonId: id(8), isDeadline: false },
      ],
    );
    const parsed = TemplateSchema.parse(template);
    expect(parsed.reviewedAt).toBe("2026-12-01T10:00:00.000Z");
    expect(parsed.anchors.map((a) => a.label)).toEqual(["Α ημερομηνία", "Β ημερομηνία"]);
    expect(parsed.steps.map((s) => [s.position, s.anchorLabel])).toEqual([
      [1, null],
      [2, "Β ημερομηνία"],
    ]);
    expect(TemplateSchema.parse(other)).toMatchObject({ anchors: [], steps: [], reviewedAt: null });
  });

  it("maps a category row to the contract", () => {
    expect(toCategory({ id: id(1), name: "Ενοχικό", groupName: "Αστικό", sortOrder: 1, archived: false })).toEqual({
      id: id(1), name: "Ενοχικό", groupName: "Αστικό", sortOrder: 1, archived: false,
    });
  });
});
