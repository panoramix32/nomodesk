// The 37 timeline events and their 16 Dropbox links. An event's `created_at` is its date and start time (12:00 when it
// has none, plus its index in milliseconds), so "newest first" lists are the same on every run. The rate is the
// snapshot of SPEC §4.3: the matter's override, else the author's default; external associates are non-billable at 0.
import { minutesBetween, dropboxUrl } from "@nomodesk/shared";
import { eventLinks, events } from "../../db/schema/events.js";
import { idOf, type SeedStep } from "../context.js";
import { SEED_EVENTS } from "../data/events.js";
import { SEED_MATTERS } from "../data/matters.js";
import { SEED_USERS } from "../data/people.js";
import { athensInstant, shiftDate } from "../dates.js";

const step: SeedStep = async (ctx) => {
  const practiceId = idOf(ctx, "practice");
  const matterByKey = new Map(SEED_MATTERS.map((m) => [m.key, m]));
  const userRate = new Map(SEED_USERS.map((u) => [u.key, u.rateCents]));

  const rows = SEED_EVENTS.map((e, index) => {
    const matter = matterByKey.get(e.matterKey) as (typeof SEED_MATTERS)[number];
    const external = !userRate.has(e.authorKey);
    const occurredOn = shiftDate(ctx.today, e.occurredOn);
    const timed = e.startTime !== null && e.endTime !== null;
    const createdAt = new Date(athensInstant(occurredOn, e.startTime ?? "12:00").getTime() + index);
    return {
      practiceId,
      matterId: idOf(ctx, e.matterKey),
      occurredOn,
      startTime: e.startTime,
      endTime: e.endTime,
      minutes: timed ? minutesBetween(e.startTime as string, e.endTime as string) : 0,
      kind: e.kind,
      note: e.note,
      authorPersonId: idOf(ctx, e.authorKey),
      billable: external ? false : e.billable,
      rateCents: external ? 0 : (matter.rateCents ?? (userRate.get(e.authorKey) as number)),
      source: "composer" as const,
      createdBy: idOf(ctx, e.authorKey),
      createdAt,
      updatedAt: createdAt,
    };
  });
  const created = await ctx.db.insert(events).values(rows).returning({ id: events.id, createdAt: events.createdAt });
  SEED_EVENTS.forEach((event, index) => {
    const at = (rows[index] as { createdAt: Date }).createdAt.getTime();
    ctx.ids[event.key] = (created.find((row) => row.createdAt.getTime() === at) as { id: string }).id;
  });

  // Each entry's links carry the positions 0, 1, 2 … in the order of its files (SPEC §3, migration 0001).
  const links = SEED_EVENTS.flatMap((e) =>
    e.files
      .filter((file) => file.dropbox)
      .map((file, position) => ({
        practiceId,
        eventId: idOf(ctx, e.key),
        url: dropboxUrl(`Συνημμένα/${file.name}`),
        label: file.name,
        kind: "dropbox" as const,
        position,
      })),
  );
  await ctx.db.insert(eventLinks).values(links);
};

export default step;
