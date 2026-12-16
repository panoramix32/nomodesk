import { CategorySchema, TemplateSchema } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import {
  assembleTemplates,
  buildCategoryPatch,
  categoryAuditAction,
  contentChanged,
  contentOfRequest,
  contentOfTemplate,
  nameTaken,
  templateChangedFields,
  toCategory,
} from "./service.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("template assembly", () => {
  it("attaches named dates by sort order and steps by position with their anchor label", () => {
    const [template, other] = assembleTemplates(
      [
        {
          id: id(1),
          categoryId: id(9),
          name: "Αποδοχή",
          sortOrder: 1,
          reviewedAt: new Date("2026-12-01T10:00:00Z"),
          reviewedBy: id(8),
          archived: false,
        },
        {
          id: id(2),
          categoryId: id(9),
          name: "Κενό",
          sortOrder: 2,
          reviewedAt: null,
          reviewedBy: null,
          archived: false,
        },
      ],
      [
        { id: id(21), templateId: id(1), label: "Β ημερομηνία", sortOrder: 2 },
        { id: id(20), templateId: id(1), label: "Α ημερομηνία", sortOrder: 1 },
        { id: id(22), templateId: id(3), label: "Άλλου προτύπου", sortOrder: 1 },
      ],
      [
        {
          id: id(31),
          templateId: id(1),
          position: 2,
          title: "Δεύτερο",
          howNote: null,
          anchorId: id(21),
          offsetValue: 6,
          offsetUnit: "months",
          ownerMode: "lead",
          ownerPersonId: null,
          isDeadline: true,
        },
        {
          id: id(30),
          templateId: id(1),
          position: 1,
          title: "Πρώτο",
          howNote: "Πώς",
          anchorId: null,
          offsetValue: 3,
          offsetUnit: "days",
          ownerMode: "person",
          ownerPersonId: id(8),
          isDeadline: false,
        },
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

  it("maps a category row and its matter count to the contract", () => {
    const row = { id: id(1), name: "Ενοχικό", groupName: "Αστικό", sortOrder: 1, archived: false };
    expect(toCategory(row, 4)).toEqual({
      id: id(1),
      name: "Ενοχικό",
      groupName: "Αστικό",
      sortOrder: 1,
      archived: false,
      matterCount: 4,
    });
    expect(CategorySchema.parse(toCategory(row, 0)).matterCount).toBe(0);
    expect(toCategory({ ...row, matterCount: 9 } as typeof row, 2).matterCount).toBe(2);
  });
});

const CATEGORY = { id: "c1", name: "Ενοχικό", groupName: "Αστικό", sortOrder: 3, archived: false };

describe("category edit", () => {
  it("lists only real changes and names an archive as such", () => {
    expect(buildCategoryPatch(CATEGORY, { name: "Ενοχικό", sortOrder: 3 }).fields).toEqual([]);
    const archive = buildCategoryPatch(CATEGORY, { archived: true, name: "Ενοχικό δίκαιο" });
    expect(archive).toEqual({ set: { name: "Ενοχικό δίκαιο", archived: true }, fields: ["name", "archived"] });
    expect(categoryAuditAction(archive.set)).toBe("archive");
    expect(categoryAuditAction({ name: "Χ" })).toBe("update");
    expect(categoryAuditAction({ archived: false })).toBe("update");
  });

  it("finds a taken name regardless of case, accents and final sigma, except the category itself", () => {
    const others = [CATEGORY, { id: "c2", name: "Ποινικός" }];
    expect(nameTaken("ενοχικο", others)).toBe(true);
    expect(nameTaken("ΠΟΙΝΙΚΟΣ", others)).toBe(true);
    expect(nameTaken("Ενοχικό", others, "c1")).toBe(false);
    expect(nameTaken("Ναυτικό", others)).toBe(false);
  });
});

const STEP_IN = {
  title: "Κατάθεση",
  howNote: "  ",
  anchorLabel: null,
  offsetValue: 3,
  offsetUnit: "days" as const,
  ownerMode: "lead" as const,
  ownerPersonId: "p-ignored",
  isDeadline: false,
};

describe("template content", () => {
  it("keeps a named owner only for ownerMode person and stores an empty note as null", () => {
    const content = contentOfRequest({
      anchors: [{ label: "Ημερομηνία επίδοσης" }],
      steps: [
        STEP_IN,
        {
          ...STEP_IN,
          ownerMode: "person",
          ownerPersonId: "p1",
          howNote: "Πρώτα\nμετά",
          anchorLabel: "Ημερομηνία επίδοσης",
        },
      ],
    });
    expect(content.anchors).toEqual(["Ημερομηνία επίδοσης"]);
    expect(content.steps[0]).toMatchObject({ howNote: null, ownerPersonId: null });
    expect(content.steps[1]).toMatchObject({
      howNote: "Πρώτα\nμετά",
      ownerPersonId: "p1",
      anchorLabel: "Ημερομηνία επίδοσης",
    });
  });

  it("detects a changed step, a changed order or a changed named date, and nothing else, as a content change", () => {
    const [template] = assembleTemplates(
      [
        {
          id: "t1",
          categoryId: "c1",
          name: "Πρότυπο",
          sortOrder: 1,
          reviewedAt: null,
          reviewedBy: null,
          archived: false,
        },
      ],
      [],
      [
        {
          id: "s1",
          templateId: "t1",
          position: 1,
          title: "Α",
          howNote: null,
          anchorId: null,
          offsetValue: 3,
          offsetUnit: "days",
          ownerMode: "lead",
          ownerPersonId: null,
          isDeadline: false,
        },
        {
          id: "s2",
          templateId: "t1",
          position: 2,
          title: "Β",
          howNote: null,
          anchorId: null,
          offsetValue: 1,
          offsetUnit: "months",
          ownerMode: "lead",
          ownerPersonId: null,
          isDeadline: true,
        },
      ],
    );
    const stored = contentOfTemplate(template as never);
    const same = contentOfRequest({
      anchors: [],
      steps: [
        { ...STEP_IN, title: "Α", howNote: null },
        { ...STEP_IN, title: "Β", howNote: null, offsetValue: 1, offsetUnit: "months", isDeadline: true },
      ],
    });
    expect(contentChanged(stored, same)).toBe(false);
    expect(templateChangedFields(template as never, { categoryId: "c1", name: "Πρότυπο" }, same)).toEqual([]);
    expect(templateChangedFields(template as never, { categoryId: "c2", name: "Άλλο", sortOrder: 4 }, same)).toEqual([
      "categoryId",
      "name",
      "sortOrder",
    ]);
    const reordered = { anchors: [], steps: [same.steps[1], same.steps[0]] } as never;
    expect(contentChanged(stored, reordered)).toBe(true);
    expect(templateChangedFields(template as never, { categoryId: "c1", name: "Πρότυπο" }, reordered)).toEqual([
      "steps",
    ]);
    const withAnchor = { ...same, anchors: ["Ημερομηνία θανάτου"] };
    expect(templateChangedFields(template as never, { categoryId: "c1", name: "Πρότυπο" }, withAnchor)).toEqual([
      "anchors",
    ]);
  });
});
