// Step chains and the 33 steps (30 open, 3 done). Due dates are shifted to the seed day, so on that day Σήμερα shows
// 2 overdue, 6 due today and 11 in the next four days.
import { chains, actions } from "../../db/schema/matters.js";
import { idOf, type SeedStep } from "../context.js";
import { SEED_MATTERS } from "../data/matters.js";
import { SEED_STEPS } from "../data/steps.js";
import { SEED_TEMPLATES } from "../data/taxonomy.js";
import { athensInstant, shiftDate } from "../dates.js";

const step: SeedStep = async (ctx) => {
  const practiceId = idOf(ctx, "practice");
  const matterByKey = new Map(SEED_MATTERS.map((m) => [m.key, m]));
  const templateName = new Map(SEED_TEMPLATES.map((t) => [t.key, t.name]));

  // One chain per (matter, chain name), in the order the steps first mention it.
  const chainKeys: { key: string; matterKey: string; name: string }[] = [];
  for (const s of SEED_STEPS) {
    if (!s.chain) continue;
    const key = `${s.matterKey}|${s.chain.name}`;
    if (!chainKeys.some((c) => c.key === key)) chainKeys.push({ key, matterKey: s.matterKey, name: s.chain.name });
  }
  const createdChains = await ctx.db
    .insert(chains)
    .values(
      chainKeys.map((c) => {
        const matter = matterByKey.get(c.matterKey);
        const fromTemplate = matter?.templateKey && templateName.get(matter.templateKey) === c.name;
        return {
          practiceId,
          matterId: idOf(ctx, c.matterKey),
          name: c.name,
          templateId: fromTemplate && matter?.templateKey ? idOf(ctx, matter.templateKey) : null,
        };
      }),
    )
    .returning({ id: chains.id, matterId: chains.matterId, name: chains.name });
  const chainId = (matterKey: string, name: string): string =>
    (createdChains.find((row) => row.matterId === idOf(ctx, matterKey) && row.name === name) as { id: string }).id;

  const created = await ctx.db
    .insert(actions)
    .values(
      SEED_STEPS.map((s) => {
        const matter = matterByKey.get(s.matterKey) as (typeof SEED_MATTERS)[number];
        const dueOn = shiftDate(ctx.today, s.dueOn);
        return {
          practiceId,
          matterId: idOf(ctx, s.matterKey),
          chainId: s.chain ? chainId(s.matterKey, s.chain.name) : null,
          position: s.chain ? s.chain.position : null,
          title: s.title,
          howNote: s.how,
          ownerPersonId: idOf(ctx, s.ownerKey),
          dueOn,
          isDeadline: s.deadline,
          dueSource: "manual" as const,
          status: s.done ? ("done" as const) : ("open" as const),
          doneAt: s.done ? athensInstant(dueOn, "12:00") : null,
          doneBy: s.done ? idOf(ctx, s.ownerKey) : null,
          createdBy: idOf(ctx, matter.leadKey),
          createdAt: athensInstant(shiftDate(ctx.today, matter.openedOn), "09:00"),
        };
      }),
    )
    .returning({ id: actions.id, title: actions.title, matterId: actions.matterId });
  for (const s of SEED_STEPS) {
    const row = created.find((r) => r.matterId === idOf(ctx, s.matterKey) && r.title === s.title);
    ctx.ids[s.key] = (row as { id: string }).id;
  }
};

export default step;
