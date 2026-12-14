// `node dist/seed.js [--reset]` (dev: `pnpm db:seed`), SPEC §9: loads the demo data. The password of every seeded user
// comes from SEED_USER_PASSWORD (12 to 128 characters, never a default). Without `--reset` it refuses to run when the
// practice already holds data; `--reset` deletes the business data first and is refused unless DEMO_MODE=true. In
// production it also needs DEMO_MODE=true: fictional data never goes into a live practice by accident. The seed day is
// the business clock's Athens date (FIXED_NOW in tests).
// Exit codes: 0 seeded · 1 refused or failed (nothing written) · 64 usage.
import { ConfigError, loadConfig } from "./config/env.js";
import { createDb } from "./db/client.js";
import { createClock } from "./lib/clock.js";
import { runSeed, SeedRefusedError } from "./seed/index.js";

export const EXIT = { ok: 0, refused: 1, usage: 64 } as const;

/** The `code` of an error or of the nearest cause that has one (ECONNREFUSED, 42P01 …); never a message. */
function causeCode(error: unknown): string | null {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current !== null && typeof current === "object"; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && /^[A-Za-z0-9_]{1,40}$/.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

async function main(args: string[]): Promise<number> {
  const unknown = args.filter((arg) => arg !== "--reset");
  if (unknown.length > 0) {
    process.stderr.write("Χρήση: seed [--reset]\n");
    return EXIT.usage;
  }
  const reset = args.includes("--reset");

  const config = loadConfig(process.env);
  if (config.NODE_ENV === "production" && !config.DEMO_MODE) {
    process.stderr.write("Το seed δεν τρέχει σε παραγωγή χωρίς DEMO_MODE=true. Δεν γράφτηκε τίποτα.\n");
    return EXIT.refused;
  }
  const password = config.SEED_USER_PASSWORD;
  if (password === undefined) {
    process.stderr.write("Ορίστε SEED_USER_PASSWORD (12 έως 128 χαρακτήρες). Δεν γράφτηκε τίποτα.\n");
    return EXIT.refused;
  }

  const { db, pool } = createDb(config);
  try {
    const summary = await runSeed(db, {
      today: createClock(config.FIXED_NOW).today(),
      password,
      reset,
      demoMode: config.DEMO_MODE,
    });
    process.stdout.write(`Seed ολοκληρώθηκε (${summary.today}): ${JSON.stringify(summary)}\n`);
    return EXIT.ok;
  } catch (error) {
    if (error instanceof SeedRefusedError) {
      process.stderr.write(`${error.message}\n`);
      return EXIT.refused;
    }
    throw error;
  } finally {
    await pool.end();
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    // Only the configuration error's own message (variable names), the error's class and its cause code (for example
    // ECONNREFUSED or a SQLSTATE): never values.
    const what = error instanceof ConfigError ? error.message : error instanceof Error ? error.name : "unknown error";
    const code = causeCode(error);
    process.stderr.write(`seed απέτυχε: ${what}${code ? ` (${code})` : ""}\n`);
    process.exitCode = EXIT.refused;
  },
);
