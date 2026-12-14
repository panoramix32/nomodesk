// Categories, procedure templates, their named dates and their steps (unreviewed: reviewed_at stays null, SPEC §4.4).
import { categories, templateAnchors, templates, templateSteps } from "../../db/schema/taxonomy.js";
import { idOf, type SeedStep } from "../context.js";
import { SEED_CATEGORIES, SEED_TEMPLATES } from "../data/taxonomy.js";

const step: SeedStep = async (ctx) => {
  const practiceId = idOf(ctx, "practice");

  const createdCategories = await ctx.db
    .insert(categories)
    .values(SEED_CATEGORIES.map((c, index) => ({ practiceId, name: c.name, groupName: c.groupName, sortOrder: index + 1 })))
    .returning({ id: categories.id, name: categories.name });
  for (const category of SEED_CATEGORIES) {
    ctx.ids[`cat:${category.key}`] = (createdCategories.find((row) => row.name === category.name) as { id: string }).id;
  }

  const createdTemplates = await ctx.db
    .insert(templates)
    .values(
      SEED_TEMPLATES.map((t, index) => ({
        practiceId,
        categoryId: idOf(ctx, `cat:${t.categoryKey}`),
        name: t.name,
        sortOrder: index + 1,
      })),
    )
    .returning({ id: templates.id, name: templates.name });
  for (const template of SEED_TEMPLATES) {
    ctx.ids[template.key] = (createdTemplates.find((row) => row.name === template.name) as { id: string }).id;
  }

  const anchorRows = SEED_TEMPLATES.flatMap((t) =>
    t.anchors.map((label, index) => ({ practiceId, templateId: idOf(ctx, t.key), label, sortOrder: index + 1 })),
  );
  const createdAnchors = anchorRows.length > 0
    ? await ctx.db.insert(templateAnchors).values(anchorRows).returning({ id: templateAnchors.id, templateId: templateAnchors.templateId, label: templateAnchors.label })
    : [];

  await ctx.db.insert(templateSteps).values(
    SEED_TEMPLATES.flatMap((t) =>
      t.steps.map((s, index) => {
        const templateId = idOf(ctx, t.key);
        const anchor = s.anchorLabel
          ? createdAnchors.find((a) => a.templateId === templateId && a.label === s.anchorLabel)
          : undefined;
        if (s.anchorLabel && !anchor) throw new Error(`seed: template "${t.name}" has no named date "${s.anchorLabel}"`);
        return {
          practiceId,
          templateId,
          position: index + 1,
          title: s.title,
          howNote: s.how,
          anchorId: anchor?.id ?? null,
          offsetValue: s.offsetValue,
          offsetUnit: s.offsetUnit,
          ownerMode: s.ownerKey === "lead" ? ("lead" as const) : ("person" as const),
          ownerPersonId: s.ownerKey === "lead" ? null : idOf(ctx, s.ownerKey),
          isDeadline: s.deadline,
        };
      }),
    ),
  );
};

export default step;
