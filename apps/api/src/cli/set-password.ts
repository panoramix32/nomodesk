// `node dist/cli/set-password.js <email>` (dev: `pnpm --filter @nomodesk/api set-password <email>`), SPEC §6, ADR-20:
// sets the password of a login, e.g. the first password of a colleague invited while mail is disabled. The password is
// read from standard input (first line when piped, hidden when typed), must be 12 to 128 characters, and is never
// printed, logged or taken from the command line. Every session of the user is revoked.
// Exit codes: 0 set · 1 refused password or failure · 2 no login with that email · 64 usage.
import { ConfigError, loadConfig } from "../config/env.js";
import { createDb } from "../db/client.js";
import { createAuthAdmin, findAuthUserIdByEmail } from "../modules/auth/admin.js";
import { passwordPolicyIssue, PASSWORD_MAX, PASSWORD_MIN } from "../modules/auth/password.js";
import { DisabledMailer } from "../modules/mail/mailer.js";
import { readPassword } from "./password-input.js";

export const EXIT = { ok: 0, refused: 1, noUser: 2, usage: 64 } as const;

async function main(args: string[]): Promise<number> {
  const email = args[0];
  if (args.length !== 1 || !email || email.startsWith("-")) {
    process.stderr.write("Χρήση: set-password <email>  (ο κωδικός διαβάζεται από την τυπική είσοδο)\n");
    return EXIT.usage;
  }
  const password = await readPassword(process.stdin, process.stderr);
  if (passwordPolicyIssue(password)) {
    process.stderr.write(`Ο κωδικός πρέπει να έχει ${PASSWORD_MIN} έως ${PASSWORD_MAX} χαρακτήρες. Δεν άλλαξε τίποτα.\n`);
    return EXIT.refused;
  }

  const config = loadConfig(process.env);
  const { db, pool } = createDb(config);
  try {
    const authUserId = await findAuthUserIdByEmail(db, email);
    if (!authUserId) {
      process.stderr.write("Δεν υπάρχει χρήστης με αυτό το email. Δεν άλλαξε τίποτα.\n");
      return EXIT.noUser;
    }
    const admin = createAuthAdmin({ db, mailer: new DisabledMailer(), webUrl: config.PUBLIC_WEB_URL });
    await admin.setPassword(authUserId, password);
    process.stdout.write("Ο κωδικός ορίστηκε· οι ενεργές συνδέσεις του χρήστη τερματίστηκαν.\n");
    return EXIT.ok;
  } finally {
    await pool.end();
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    // Only the configuration error's own message (variable names) or the error's class: never values.
    const what = error instanceof ConfigError ? error.message : error instanceof Error ? error.name : "unknown error";
    process.stderr.write(`set-password απέτυχε: ${what}\n`);
    process.exitCode = EXIT.refused;
  },
);
