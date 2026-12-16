// The command line of `create-admin` (SPEC §6 "First administrator", ADR-34), parsed and validated without touching
// anything: a usage error (exit code 64) is decided here, before any input is read or any connection is opened.
//   create-admin --practice "<office name>" --name "<full name>" --email <address> [--password-fd <n>]
// The password is never an argument: `--password`, `--password=…` and any positional value are usage errors. No
// message built here repeats a value of the command line, so a password typed by mistake is never echoed.
import { Email, FIELD_LIMITS, requiredText } from "@nomodesk/shared";

/** A practice name: 1 to 200 characters after trimming (SPEC §6), under the text rule of SPEC §5.2. */
export const PRACTICE_NAME_MAX = 200;
/** The lowest descriptor `--password-fd` accepts: 0, 1 and 2 are the standard streams. */
export const PASSWORD_FD_MIN = 3;

export type UsageReason =
  | "password-argument"
  | "unknown-option"
  | "positional"
  | "missing-value"
  | "duplicate"
  | "missing-option"
  | "bad-fd"
  | "invalid-practice"
  | "invalid-name"
  | "invalid-email";

export interface CreateAdminArgs {
  /** Trimmed. */
  practiceName: string;
  /** Trimmed. */
  fullName: string;
  /** As validated; stored normalised (trimmed, lower case) as the invitation stores it. */
  email: string;
  /** Null: the password comes from standard input. */
  passwordFd: number | null;
}

export type ParsedArgs = ({ ok: true } & CreateAdminArgs) | { ok: false; reason: UsageReason };

export const USAGE =
  'Χρήση: create-admin --practice "<όνομα γραφείου>" --name "<ονοματεπώνυμο>" --email <διεύθυνση> [--password-fd <n>]  ' +
  "(ο κωδικός διαβάζεται από την τυπική είσοδο ή από τον περιγραφέα n, ποτέ από τη γραμμή εντολών)";

/** One Greek line per reason; none of them carries a value of the command line. */
export const USAGE_MESSAGES: Record<UsageReason, string> = {
  "password-argument":
    "Ο κωδικός δεν δίνεται ποτέ στη γραμμή εντολών· δώστε τον στην τυπική είσοδο ή με --password-fd <n>. Δεν δημιουργήθηκε τίποτα.",
  "unknown-option": "Άγνωστη επιλογή. Δεν δημιουργήθηκε τίποτα.",
  positional: "Η εντολή δεν δέχεται τιμές χωρίς επιλογή. Δεν δημιουργήθηκε τίποτα.",
  "missing-value": "Μια επιλογή δόθηκε χωρίς τιμή. Δεν δημιουργήθηκε τίποτα.",
  duplicate: "Μια επιλογή δόθηκε δύο φορές. Δεν δημιουργήθηκε τίποτα.",
  "missing-option": "Λείπει μία από τις --practice, --name, --email. Δεν δημιουργήθηκε τίποτα.",
  "bad-fd": `Το --password-fd θέλει αριθμό περιγραφέα από ${PASSWORD_FD_MIN} και πάνω. Δεν δημιουργήθηκε τίποτα.`,
  "invalid-practice": `Το όνομα του γραφείου θέλει 1 έως ${PRACTICE_NAME_MAX} χαρακτήρες χωρίς χαρακτήρες ελέγχου. Δεν δημιουργήθηκε τίποτα.`,
  "invalid-name": `Το ονοματεπώνυμο θέλει 1 έως ${FIELD_LIMITS.personName} χαρακτήρες χωρίς χαρακτήρες ελέγχου. Δεν δημιουργήθηκε τίποτα.`,
  "invalid-email": "Η διεύθυνση email δεν είναι έγκυρη. Δεν δημιουργήθηκε τίποτα.",
};

const OPTIONS = ["--practice", "--name", "--email", "--password-fd"] as const;
type OptionName = (typeof OPTIONS)[number];

const practiceRule = requiredText(PRACTICE_NAME_MAX);
const nameRule = requiredText(FIELD_LIMITS.personName);

/** True for `--password` and `--password=…` (and nothing else: `--password-fd` is the descriptor option). */
function isPasswordArgument(token: string): boolean {
  return token === "--password" || token.startsWith("--password=");
}

function isOption(name: string): name is OptionName {
  return (OPTIONS as readonly string[]).includes(name);
}

/** Parses `argv` (without node and the script). Pure: reads nothing, writes nothing. */
export function parseCreateAdminArgs(argv: readonly string[]): ParsedArgs {
  // The password on the command line is named as such wherever it stands, before any other complaint.
  if (argv.some(isPasswordArgument)) return { ok: false, reason: "password-argument" };

  const values = new Map<OptionName, string>();
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i] as string;
    if (token === "--" || !token.startsWith("-")) return { ok: false, reason: "positional" };
    const eq = token.indexOf("=");
    const name = eq === -1 ? token : token.slice(0, eq);
    if (!isOption(name)) return { ok: false, reason: "unknown-option" };
    let value: string | undefined;
    if (eq !== -1) {
      value = token.slice(eq + 1);
    } else {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) return { ok: false, reason: "missing-value" };
      value = next;
      i++;
    }
    if (values.has(name)) return { ok: false, reason: "duplicate" };
    values.set(name, value);
  }

  const practice = values.get("--practice");
  const name = values.get("--name");
  const email = values.get("--email");
  if (practice === undefined || name === undefined || email === undefined) return { ok: false, reason: "missing-option" };

  let passwordFd: number | null = null;
  const fd = values.get("--password-fd");
  if (fd !== undefined) {
    if (!/^\d{1,6}$/.test(fd)) return { ok: false, reason: "bad-fd" };
    passwordFd = Number(fd);
    if (passwordFd < PASSWORD_FD_MIN) return { ok: false, reason: "bad-fd" };
  }

  const practiceName = practiceRule.safeParse(practice);
  if (!practiceName.success) return { ok: false, reason: "invalid-practice" };
  const fullName = nameRule.safeParse(name);
  if (!fullName.success) return { ok: false, reason: "invalid-name" };
  const address = Email.safeParse(email);
  if (!address.success) return { ok: false, reason: "invalid-email" };

  return { ok: true, practiceName: practiceName.data, fullName: fullName.data, email: address.data, passwordFd };
}
