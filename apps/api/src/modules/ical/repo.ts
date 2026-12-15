// Data access of the calendar feed (SPEC §3 `calendar_feeds`, §4.10). One row per person (unique person_id), holding
// the SHA-256 of the token only. The public lookup joins the owner and accepts only an active staff user, so a revoked
// token, an unknown one and the token of a deactivated person take the same path: no row. The steps query selects the
// columns the feed shows and nothing else (no note, no client, no file), scoped by the feed owner's practice.
import { and, asc, eq, gte, isNotNull, lte, or, sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { actions, calendarFeeds, matters, people } from "../../db/schema/index.js";
import type { IcsEvent } from "./ics.js";
import type { FeedWindow } from "./service.js";

export interface FeedStatusRow {
  createdAt: Date;
  lastUsedAt: Date | null;
}

export interface FeedOwnerRow {
  feedId: string;
  practiceId: string;
  personId: string;
  tokenHash: string;
}

export const icalRepo = {
  async status(db: Db | Tx, practiceId: string, personId: string): Promise<FeedStatusRow | null> {
    const rows = await (db as Db)
      .select({ createdAt: calendarFeeds.createdAt, lastUsedAt: calendarFeeds.lastUsedAt })
      .from(calendarFeeds)
      .where(and(eq(calendarFeeds.practiceId, practiceId), eq(calendarFeeds.personId, personId)))
      .limit(1);
    return rows[0] ?? null;
  },

  /**
   * Creates the person's feed or replaces its hash (the old token stops working in the same statement). Returns the
   * row and whether a previous feed was replaced. Concurrent creates for one person settle on the unique person_id.
   */
  async upsert(
    tx: Tx,
    practiceId: string,
    personId: string,
    tokenHash: string,
  ): Promise<{ feedId: string; createdAt: Date; replaced: boolean }> {
    const previous = await tx
      .select({ id: calendarFeeds.id })
      .from(calendarFeeds)
      .where(and(eq(calendarFeeds.practiceId, practiceId), eq(calendarFeeds.personId, personId)))
      .for("update");
    const rows = await tx
      .insert(calendarFeeds)
      .values({ practiceId, personId, tokenHash })
      .onConflictDoUpdate({
        target: calendarFeeds.personId,
        set: { tokenHash, createdAt: sql`now()`, lastUsedAt: null },
        setWhere: eq(calendarFeeds.practiceId, practiceId),
      })
      .returning({ feedId: calendarFeeds.id, createdAt: calendarFeeds.createdAt });
    const row = rows[0];
    if (!row) throw new Error("calendar feed upsert returned no row");
    return { ...row, replaced: previous.length > 0 };
  },

  /** Deletes the person's feed; the id of the deleted row, or null when there was none. */
  async revoke(tx: Tx, practiceId: string, personId: string): Promise<string | null> {
    const rows = await tx
      .delete(calendarFeeds)
      .where(and(eq(calendarFeeds.practiceId, practiceId), eq(calendarFeeds.personId, personId)))
      .returning({ id: calendarFeeds.id });
    return rows[0]?.id ?? null;
  },

  /** The feed of a token hash whose owner is an active staff user, or null (unknown, revoked or inactive owner). */
  async findByHash(db: Db | Tx, tokenHash: string): Promise<FeedOwnerRow | null> {
    const rows = await (db as Db)
      .select({
        feedId: calendarFeeds.id,
        practiceId: calendarFeeds.practiceId,
        personId: calendarFeeds.personId,
        tokenHash: calendarFeeds.tokenHash,
      })
      .from(calendarFeeds)
      .innerJoin(people, and(eq(people.id, calendarFeeds.personId), eq(people.practiceId, calendarFeeds.practiceId)))
      .where(and(eq(calendarFeeds.tokenHash, tokenHash), eq(people.active, true), eq(people.kind, "user")))
      .limit(1);
    return rows[0] ?? null;
  },

  /**
   * Marks a fetch, only while the feed still carries this hash (a revocation or replacement that committed since the
   * lookup makes this false). The row lock makes a concurrent revocation wait for the fetch's transaction.
   */
  async touch(tx: Tx, feedId: string, tokenHash: string): Promise<boolean> {
    const rows = await tx
      .update(calendarFeeds)
      .set({ lastUsedAt: sql`now()` })
      .where(and(eq(calendarFeeds.id, feedId), eq(calendarFeeds.tokenHash, tokenHash)))
      .returning({ id: calendarFeeds.id });
    return rows.length > 0;
  },

  /**
   * The steps of the feed (SPEC §4.10): open, dated within the window, on an active matter of the practice, and either
   * owned by the person or marked as a deadline (Προθεσμία). Only the columns an event shows are read.
   */
  async feedSteps(db: Db | Tx, practiceId: string, personId: string, window: FeedWindow): Promise<IcsEvent[]> {
    const rows = await (db as Db)
      .select({
        stepId: actions.id,
        dueOn: actions.dueOn,
        title: actions.title,
        isDeadline: actions.isDeadline,
        matterId: matters.id,
        matterCode: matters.code,
        ownerName: people.fullName,
      })
      .from(actions)
      .innerJoin(matters, and(eq(matters.id, actions.matterId), eq(matters.practiceId, actions.practiceId)))
      .innerJoin(people, and(eq(people.id, actions.ownerPersonId), eq(people.practiceId, actions.practiceId)))
      .where(
        and(
          eq(actions.practiceId, practiceId),
          eq(actions.status, "open"),
          isNotNull(actions.dueOn),
          gte(actions.dueOn, window.from),
          lte(actions.dueOn, window.to),
          eq(matters.status, "active"),
          or(eq(actions.ownerPersonId, personId), eq(actions.isDeadline, true)),
        ),
      )
      .orderBy(asc(actions.dueOn), asc(matters.code), asc(actions.id));
    return rows.map((row) => ({ ...row, dueOn: row.dueOn as string }));
  },
};
