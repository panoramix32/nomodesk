// `node dist/cli/create-admin.js --practice "<office name>" --name "<full name>" --email <address> [--password-fd <n>]`
// (dev: `pnpm --filter @nomodesk/api create-admin …`), SPEC §6 "First administrator", ADR-34: creates, on a database
// without a practice and without a person, the practice (Europe/Athens), a login with a password, the person who is
// its first administrator and one audit row, in one transaction. It works with DEMO_MODE true or false (it never
// reads the flag). The password is read from standard input (first line when piped, hidden when typed) or from the
// descriptor of --password-fd; it is never an argument, never printed and never logged. Flow: create-admin-run.ts.
// Exit codes: 0 created · 1 refused password or failure · 3 a practice or a person exists · 64 usage.
import { runCreateAdmin } from "./create-admin-run.js";

runCreateAdmin(process.argv.slice(2), {
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
  env: process.env,
}).then(
  (code) => {
    process.exitCode = code;
  },
  () => {
    // runCreateAdmin never throws; this is the last guard, and it prints no detail.
    process.stderr.write("create-admin απέτυχε. Δεν δημιουργήθηκε τίποτα.\n");
    process.exitCode = 1;
  },
);
