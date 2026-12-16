// The flow of `create-admin` behind its entry point (create-admin.ts), with its streams injected so the paths that
// refuse before any input or connection can be tested without a process. Order:
//   1. the command line (usage error 64: nothing read, nothing opened)
//   2. the configuration, loaded as `set-password` loads it (DEMO_MODE is never consulted)
//   3. a first look at the data, so an operator is not asked for a password on a database it will refuse (3);
//      the binding check is the one inside the transaction, behind the advisory lock (first-admin.ts)
//   4. the password: standard input (first line if piped, hidden if typed) or, with --password-fd, that descriptor to
//      its end, first line; the 12..128 rule of the app (1)
//   5. the transaction (0, 3, or 1 with nothing created)
// What leaves the process: Greek lines naming the practice and the address on success; on a failure the variable names
// of a configuration error, or the class / code of an error, never a value, a connection string or a stack trace.
import { createReadStream } from "node:fs";
import { ConfigError, loadConfig } from "../config/env.js";
import { createDb } from "../db/client.js";
import { createAuthAdmin } from "../modules/auth/admin.js";
import { passwordPolicyIssue, PASSWORD_MAX, PASSWORD_MIN } from "../modules/auth/password.js";
import { DisabledMailer } from "../modules/mail/mailer.js";
import { parseCreateAdminArgs, USAGE, USAGE_MESSAGES } from "./create-admin-args.js";
import { createFirstAdmin, DatabaseNotEmptyError, existingCounts, isEmpty, LoginExistsError } from "./first-admin.js";
import { firstLine, readPassword, readPiped, type PasswordStream } from "./password-input.js";

export const EXIT = { ok: 0, refused: 1, notEmpty: 3, usage: 64 } as const;

export interface Output {
  write(text: string): unknown;
}

export interface CreateAdminIo {
  stdin: PasswordStream;
  stdout: Output;
  stderr: Output;
  env: NodeJS.ProcessEnv;
  /** Opens a readable stream on a file descriptor (`--password-fd`); `fs.createReadStream` by default. */
  openFd?: (fd: number) => NodeJS.ReadableStream;
}

export const MESSAGES = {
  notEmpty:
    "Η βάση έχει ήδη γραφείο ή πρόσωπα· το create-admin τρέχει μόνο σε άδεια βάση. Δεν άλλαξε τίποτα. " +
    "Για νέο διαχειριστή χρησιμοποιήστε την πρόσκληση από τη διαχείριση χρηστών.",
  passwordPolicy: `Ο κωδικός πρέπει να έχει ${PASSWORD_MIN} έως ${PASSWORD_MAX} χαρακτήρες. Δεν δημιουργήθηκε τίποτα.`,
  cancelled: "Ακυρώθηκε. Δεν δημιουργήθηκε τίποτα.",
  stdinUnreadable: "Ο κωδικός δεν διαβάστηκε από την τυπική είσοδο. Δεν δημιουργήθηκε τίποτα.",
  fdUnreadable:"Ο κωδικός δεν διαβάστηκε από τον περιγραφέα του --password-fd. Δεν δημιουργήθηκε τίποτα.",
  loginExists:
    "Υπάρχει ήδη σύνδεση (auth_user) με αυτή τη διεύθυνση χωρίς πρόσωπο· αφαιρέστε την πρώτα. Δεν δημιουργήθηκε τίποτα.",
} as const;

const SAFE_CODE = /^[A-Z0-9_]{2,24}$/;

/** A failure described without values: the variable names of a configuration error, else the class and a plain code. */
export function describeFailure(error: unknown): string {
  if (error instanceof ConfigError) return `μη έγκυρη ρύθμιση των μεταβλητών ${error.variables.join(", ")}`;
  if (!(error instanceof Error)) return "άγνωστο σφάλμα";
  const code = (error as { code?: unknown }).code ?? (error.cause as { code?: unknown } | undefined)?.code;
  return typeof code === "string" && SAFE_CODE.test(code) ? `${error.name} (${code})` : error.name;
}

function defaultOpenFd(fd: number): NodeJS.ReadableStream {
  return createReadStream("", { fd, autoClose: true });
}

async function readThePassword(io: CreateAdminIo, passwordFd: number | null): Promise<string> {
  if (passwordFd === null) return readPassword(io.stdin, io.stderr as NodeJS.WritableStream);
  return firstLine(await readPiped((io.openFd ?? defaultOpenFd)(passwordFd)));
}

/** Runs the command and returns its exit code; never throws. */
export async function runCreateAdmin(argv: readonly string[], io: CreateAdminIo): Promise<number> {
  const say = (line: string) => io.stdout.write(`${line}\n`);
  const complain = (line: string) => io.stderr.write(`${line}\n`);

  const args = parseCreateAdminArgs(argv);
  if (!args.ok) {
    complain(USAGE_MESSAGES[args.reason]);
    complain(USAGE);
    return EXIT.usage;
  }

  let handle: ReturnType<typeof createDb>;
  let webUrl: string;
  try {
    const config = loadConfig(io.env);
    webUrl = config.PUBLIC_WEB_URL;
    handle = createDb(config);
  } catch (error) {
    complain(`create-admin απέτυχε: ${describeFailure(error)}. Δεν δημιουργήθηκε τίποτα.`);
    return EXIT.refused;
  }

  try {
    if (!isEmpty(await existingCounts(handle.db))) {
      complain(MESSAGES.notEmpty);
      return EXIT.notEmpty;
    }

    let password: string;
    try {
      password = await readThePassword(io, args.passwordFd);
    } catch (error) {
      const cancelled = error instanceof Error && error.message === "cancelled";
      complain(cancelled ? MESSAGES.cancelled : args.passwordFd === null ? MESSAGES.stdinUnreadable : MESSAGES.fdUnreadable);
      return EXIT.refused;
    }
    if (passwordPolicyIssue(password)) {
      complain(MESSAGES.passwordPolicy);
      return EXIT.refused;
    }

    const authAdmin = createAuthAdmin({ db: handle.db, mailer: new DisabledMailer(), webUrl });
    const created = await createFirstAdmin(handle.db, authAdmin, {
      practiceName: args.practiceName,
      fullName: args.fullName,
      email: args.email,
      password,
    });
    say(`Δημιουργήθηκε το γραφείο «${args.practiceName}» και ο πρώτος διαχειριστής του, ${created.email}.`);
    return EXIT.ok;
  } catch (error) {
    if (error instanceof DatabaseNotEmptyError) {
      complain(MESSAGES.notEmpty);
      return EXIT.notEmpty;
    }
    if (error instanceof LoginExistsError) {
      complain(MESSAGES.loginExists);
      return EXIT.refused;
    }
    complain(`create-admin απέτυχε: ${describeFailure(error)}. Δεν δημιουργήθηκε τίποτα.`);
    return EXIT.refused;
  } finally {
    await handle.pool.end().catch(() => {});
  }
}
