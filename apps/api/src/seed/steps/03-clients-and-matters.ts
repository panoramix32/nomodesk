// Clients, matters (codes from the shifted opening year, counters set to match), their people and named dates.
import { formatMatterCode, normalizeGreek, yearOf } from "@nomodesk/shared";
import { clients } from "../../db/schema/clients.js";
import { matterAnchorDates, matterCounters, matterPeople, matters } from "../../db/schema/matters.js";
import { idOf, type SeedStep } from "../context.js";
import { SEED_CLIENTS } from "../data/clients.js";
import { SEED_MATTER_ANCHOR_DATES, SEED_MATTERS } from "../data/matters.js";
import { athensInstant, shiftDate } from "../dates.js";

const step: SeedStep = async (ctx) => {
  const practiceId = idOf(ctx, "practice");
  const creator = idOf(ctx, "MT");

  const createdClients = await ctx.db
    .insert(clients)
    .values(
      SEED_CLIENTS.map((c) => ({
        practiceId,
        name: c.name,
        shortName: c.shortName,
        type: c.type,
        taxId: c.taxId,
        city: c.city,
        contactName: c.contactName,
        phone: c.phone,
        email: c.email,
        dropboxRef: c.dropboxRef,
        clientSince: c.clientSince,
        nameSearch: normalizeGreek(c.name),
        createdBy: creator,
      })),
    )
    .returning({ id: clients.id, name: clients.name });
  for (const client of SEED_CLIENTS) {
    ctx.ids[client.key] = (createdClients.find((row) => row.name === client.name) as { id: string }).id;
  }

  const lastSeqByYear = new Map<number, number>();
  const matterRows = SEED_MATTERS.map((m) => {
    const openedOn = shiftDate(ctx.today, m.openedOn);
    const year = yearOf(openedOn);
    lastSeqByYear.set(year, Math.max(lastSeqByYear.get(year) ?? 0, m.seq));
    return {
      practiceId,
      clientId: idOf(ctx, m.clientKey),
      code: formatMatterCode(year, m.seq),
      year,
      seq: m.seq,
      categoryId: idOf(ctx, `cat:${m.categoryKey}`),
      templateId: m.templateKey ? idOf(ctx, m.templateKey) : null,
      title: m.title,
      titleSearch: normalizeGreek(m.title),
      status: m.status,
      leadPersonId: idOf(ctx, m.leadKey),
      counterparty: m.counterparty,
      dropboxRef: m.dropboxRef,
      rateCents: m.rateCents,
      openedOn,
      closedOn: m.closedOn ? shiftDate(ctx.today, m.closedOn) : null,
      createdBy: idOf(ctx, m.leadKey),
      createdAt: athensInstant(openedOn, "09:00"),
    };
  });
  const createdMatters = await ctx.db.insert(matters).values(matterRows).returning({ id: matters.id, code: matters.code });
  SEED_MATTERS.forEach((matter, index) => {
    const code = (matterRows[index] as { code: string }).code;
    ctx.ids[matter.key] = (createdMatters.find((row) => row.code === code) as { id: string }).id;
  });

  await ctx.db
    .insert(matterCounters)
    .values([...lastSeqByYear].map(([year, lastSeq]) => ({ practiceId, year, lastSeq })));

  await ctx.db.insert(matterPeople).values(
    SEED_MATTERS.flatMap((m) =>
      m.peopleKeys.map((personKey) => ({ practiceId, matterId: idOf(ctx, m.key), personId: idOf(ctx, personKey) })),
    ),
  );

  await ctx.db.insert(matterAnchorDates).values(
    SEED_MATTER_ANCHOR_DATES.map((a) => ({
      practiceId,
      matterId: idOf(ctx, a.matterKey),
      label: a.label,
      valueOn: shiftDate(ctx.today, a.valueOn),
    })),
  );
};

export default step;
