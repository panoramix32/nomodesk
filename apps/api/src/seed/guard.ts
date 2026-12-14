// The data guard of the seed (a ruling stricter than SPEC §9, on purpose): DEMO_MODE=true is one switch, and
// .env.example ships it as true, so a misconfigured server could otherwise reset a real practice. This guard looks at
// the data instead and runs inside the seed's transaction before anything is written or deleted.
//   - Reset refuses unless every non-null email in `auth_user`, `people` and `clients` is on a reserved fictional
//     domain: `.example` or `.test` (RFC 2606), as the domain itself or any subdomain. `.invalid` is deliberately NOT
//     accepted: the seed never uses it, so an address there is not seed data. A real-looking address anywhere refuses.
//   - Any run (reset or not) refuses when a practice row carries a name other than the demo practice name the seed
//     itself writes: that is a bootstrapped real practice, and the seed never renames it.
// Messages name the table and the number of offending rows, never an address or a name.
import { sql } from "drizzle-orm";
import type { Db, Tx } from "../db/client.js";
import { PRACTICE_NAME } from "./data/people.js";
import { SeedRefusedError } from "./errors.js";

/** The tables whose emails must be fictional before a reset (column is `email` in each). */
export const EMAIL_TABLES = ["auth_user", "people", "clients"] as const;

/** `…@example`, `…@x.example`, `…@test`, `…@x.test` (case-insensitive, nothing after the TLD). */
export const FICTIONAL_EMAIL = "@([^@]+\\.)?(example|test)$";

export async function assertDemoData(tx: Db | Tx, options: { reset: boolean }): Promise<void> {
  const foreign = await tx.execute(sql`select count(*)::int as n from practices where name <> ${PRACTICE_NAME}`);
  if (Number((foreign.rows[0] as { n: number }).n) > 0) {
    throw new SeedRefusedError(
      "not-demo-data",
      options.reset
        ? "reset refused: the practice is not the demo practice; nothing was deleted"
        : "the seed refused: the practice is not the demo practice and is never renamed; nothing was written",
    );
  }
  if (!options.reset) return;

  const offending: string[] = [];
  for (const table of EMAIL_TABLES) {
    const result = await tx.execute(
      sql`select count(*)::int as n from ${sql.identifier(table)} where email is not null and email !~* ${FICTIONAL_EMAIL}`,
    );
    const n = Number((result.rows[0] as { n: number }).n);
    if (n > 0) offending.push(`${n} in ${table}`);
  }
  if (offending.length > 0) {
    throw new SeedRefusedError(
      "not-demo-data",
      `reset refused: rows with an email outside the reserved .example and .test domains (${offending.join(", ")}); nothing was deleted`,
    );
  }
}
