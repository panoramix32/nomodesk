// The practice row, the six users (each with a login made through AuthAdmin) and the five external associates.
import { eq } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { people } from "../../db/schema/people.js";
import { practices } from "../../db/schema/practices.js";
import { createAuthAdmin } from "../../modules/auth/admin.js";
import { DisabledMailer } from "../../modules/mail/mailer.js";
import type { SeedStep } from "../context.js";
import { PRACTICE_NAME, SEED_EXTERNALS, SEED_USERS } from "../data/people.js";

const step: SeedStep = async (ctx) => {
  // v1 runs one practice: a reset keeps its row, an empty database gets it now.
  const existing = await ctx.db.select({ id: practices.id }).from(practices).limit(1);
  const first = existing[0];
  if (first) {
    await ctx.db.update(practices).set({ name: PRACTICE_NAME }).where(eq(practices.id, first.id));
    ctx.ids.practice = first.id;
  } else {
    const created = await ctx.db.insert(practices).values({ name: PRACTICE_NAME }).returning({ id: practices.id });
    ctx.ids.practice = (created[0] as { id: string }).id;
  }
  const practiceId = ctx.ids.practice;

  // createUserWithPassword only uses the handle it is given; mail is never sent by the seed.
  const authAdmin = createAuthAdmin({ db: ctx.db as Db, mailer: new DisabledMailer(), webUrl: "http://localhost:3000" });
  for (const user of SEED_USERS) {
    const { authUserId } = await authAdmin.createUserWithPassword(ctx.db, {
      email: user.email,
      name: user.fullName,
      password: ctx.password,
    });
    const created = await ctx.db
      .insert(people)
      .values({
        practiceId,
        kind: "user",
        fullName: user.fullName,
        initials: user.initials,
        roleTitle: user.roleTitle,
        office: user.office,
        email: user.email,
        defaultRateCents: user.rateCents,
        isAdmin: user.isAdmin,
        active: true,
        authUserId,
      })
      .returning({ id: people.id });
    ctx.ids[user.key] = (created[0] as { id: string }).id;
  }

  const externals = await ctx.db
    .insert(people)
    .values(
      SEED_EXTERNALS.map((external) => ({
        practiceId,
        kind: "external" as const,
        fullName: external.fullName,
        initials: initialsOf(external.fullName),
        roleTitle: external.roleTitle,
        defaultRateCents: 0,
        active: true,
      })),
    )
    .returning({ id: people.id, fullName: people.fullName });
  for (const external of SEED_EXTERNALS) {
    const row = externals.find((candidate) => candidate.fullName === external.fullName);
    ctx.ids[external.key] = (row as { id: string }).id;
  }
};

/** Two-letter initials of "Σοφία Καραγιάννη" -> "ΣΚ". */
export function initialsOf(fullName: string): string {
  return fullName
    .split(/\s+/)
    .filter((word) => word !== "")
    .slice(0, 2)
    .map((word) => (word[0] as string).toUpperCase())
    .join("");
}

export default step;
