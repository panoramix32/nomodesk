// The only shape in which an error reaches the log (SPEC §2.4, §11). A database error carries the values of the
// statement that failed: drizzle's DrizzleQueryError has the SQL and the bound parameters in `message`, `query` and
// `params`; pg's DatabaseError copies values into `message` (`invalid input syntax for type uuid: "…"`) and `detail`
// (`Key (email)=(…) already exists`). In a law office those values are client names, e-mail addresses, tax numbers,
// search text and the text of privileged notes. So an error is reduced to an allow-list: its class, a stable code
// (SQLSTATE, Node or problem code), the object names pg reports (constraint, table, column, never a value), the stack
// frames, and the message only for our own error classes, whose message is built from codes and names. The same applies
// along `cause` and AggregateError's `errors`, with a depth limit and protection against cycles. Everything else is
// dropped, whatever it is called.
//
// Stack frames: V8's stack string is "<name>: <message>\n<frames>", and the message can span lines that look exactly like
// frames (a note "…\n    at court the client …" bound as a parameter). So the header is removed structurally, by
// rebuilding it from the error's own name and message and cutting that exact prefix; when it cannot be rebuilt (stack
// reassigned, message changed after construction) no frame is logged at all. The remaining lines are then kept only if
// they match a strict V8 frame grammar ending in ":<line>:<column>" (or a native/anonymous location), and are capped.

/** The serialised form of any thrown value. */
export interface SafeError {
  type: string;
  code?: string | number;
  statusCode?: number;
  message?: string;
  /** pg's object names: identifiers of the schema, never values. */
  constraint?: string;
  table?: string;
  column?: string;
  schema?: string;
  dataType?: string;
  severity?: string;
  routine?: string;
  syscall?: string;
  /** zod issues: field path and issue code only. */
  issues?: Array<{ path: string; code: string }>;
  stack?: string;
  cause?: SafeError;
  errors?: SafeError[];
  /** Set when the depth limit or a cycle cut the chain here. */
  truncated?: true;
}

export const SAFE_ERROR_MAX_DEPTH = 4;
const MAX_FRAMES = 25;
const MAX_AGGREGATE = 10;
const MAX_ISSUES = 10;
const MAX_MESSAGE = 300;
const MAX_FRAME_LENGTH = 300;

/**
 * Our error classes, whose message is built from codes and variable or member names, never from user values. Plain
 * Error, TypeError and the like are not here: libraries build them from anything (nodemailer echoes the recipient
 * address and the SMTP answer), so they are logged by class and code only.
 */
const SAFE_MESSAGE_NAMES: ReadonlySet<string> = new Set(["AppError", "AuditEntryError", "ConfigError", "SeedRefusedError"]);
/** Members that only a database error has; each one can hold a value of the failing statement. */
const DATABASE_MEMBERS = ["query", "params", "detail", "where", "hint", "internalQuery", "severity", "routine"] as const;
/** Text that only a database error message contains; a message copied from one is dropped too. */
const DATABASE_TEXT = /Failed query|params:|Key \(|violates|syntax for type|invalid input/i;

const CODE = /^[A-Za-z0-9_.:-]{1,64}$/;
const IDENTIFIER = /^[A-Za-z0-9_$.-]{1,128}$/;
const PATH_SEGMENT = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/;

const produced = new WeakSet<object>();

/** True for an object this module produced (the pino serialisers pass it through unchanged). */
export function isSafeError(value: unknown): value is SafeError {
  return typeof value === "object" && value !== null && produced.has(value);
}

function className(value: object): string {
  const ctor = (value as { constructor?: { name?: unknown } }).constructor;
  if (typeof ctor?.name === "string" && ctor.name !== "" && ctor.name !== "Object") return ctor.name;
  const name = (value as { name?: unknown }).name;
  return typeof name === "string" && IDENTIFIER.test(name) ? name : "Object";
}

function isDatabaseError(value: Record<string, unknown>): boolean {
  return DATABASE_MEMBERS.some((member) => member in value) || className(value) === "DatabaseError";
}

function messageIsSafe(value: Record<string, unknown>): boolean {
  if (isDatabaseError(value)) return false;
  const name = value.name;
  const known =
    (value instanceof Error && typeof name === "string" && SAFE_MESSAGE_NAMES.has(name)) ||
    (typeof value.code === "string" && value.code.startsWith("FST_ERR_"));
  if (!known || typeof value.message !== "string") return false;
  return !DATABASE_TEXT.test(value.message);
}

function pick(value: Record<string, unknown>, key: string, pattern: RegExp): string | undefined {
  const member = value[key];
  return typeof member === "string" && pattern.test(member) ? member : undefined;
}

// One V8 frame line: "    at [async |new ]fn [as alias] (location)" or "    at [async ]path:line:col". The function
// part has no whitespace; a location is a file: or node: URL, a POSIX path or a Windows drive path ending in
// ":<line>:<column>", or <anonymous>, native or "index N". eval frames and anything else are dropped.
const FN = String.raw`(?:async |new )?[A-Za-z_$<][\w$.<>\[\]]*(?: \[as [\w$.<>]+\])?`;
const PATH = String.raw`(?:(?:file|node):[^\s()]+|\/[^\s()]+|[A-Za-z]:\\[^()]+)`;
const LOCATION = `${PATH}:\\d+:\\d+`;
const FRAME = new RegExp(`^ {4}at (?:${FN} \\((?:${LOCATION}|<anonymous>|native|index \\d+)\\)|(?:async )?${LOCATION})$`);

/** The names V8 may have used in the stack header: own and inherited `name`s, the constructor's name, "Error". */
function headerNames(err: Record<string, unknown>): string[] {
  const names = new Set<string>();
  for (let o: object | null = err; o !== null; o = Object.getPrototypeOf(o) as object | null) {
    const name = Object.getOwnPropertyDescriptor(o, "name")?.value;
    if (typeof name === "string") names.add(name);
  }
  const ctor = (err as { constructor?: { name?: unknown } }).constructor?.name;
  if (typeof ctor === "string") names.add(ctor);
  names.add("Error");
  return [...names];
}

/** The stack without its header, or null when the header cannot be rebuilt from the error's name and message. */
function stripHeader(err: Record<string, unknown>, stack: string): string | null {
  const message = err.message === undefined ? "" : err.message;
  if (typeof message !== "string") return null;
  let rest: string | null = null;
  let matched = -1;
  for (const name of headerNames(err)) {
    const header = name === "" ? message : message === "" ? name : `${name}: ${message}`;
    if (header.length <= matched) continue;
    if (stack === header) {
      rest = "";
      matched = header.length;
    } else if (stack.startsWith(`${header}\n`)) {
      rest = stack.slice(header.length + 1);
      matched = header.length;
    }
  }
  return rest;
}

/** The lines of a header-less stack that are V8 frames; everything else is dropped. */
export function frameLines(rest: string): string[] {
  return rest
    .split("\n")
    .filter((line) => line.length <= MAX_FRAME_LENGTH && FRAME.test(line))
    .slice(0, MAX_FRAMES);
}

/** The class followed by the stack frames, the message structurally removed; undefined when that is not possible. */
export function frames(err: Record<string, unknown>, type: string): string | undefined {
  const stack = err.stack;
  if (typeof stack !== "string") return undefined;
  const rest = stripHeader(err, stack);
  if (rest === null) return undefined;
  const lines = frameLines(rest);
  return lines.length === 0 ? undefined : [type, ...lines].join("\n");
}

function issues(value: unknown): SafeError["issues"] {
  if (!Array.isArray(value)) return undefined;
  return value.slice(0, MAX_ISSUES).map((issue: unknown) => {
    const { path, code } = (issue ?? {}) as { path?: unknown; code?: unknown };
    const segments = Array.isArray(path)
      ? path.map((s: unknown) => (typeof s === "number" ? String(s) : typeof s === "string" && PATH_SEGMENT.test(s) ? s : "[key]"))
      : [];
    return { path: segments.join("."), code: typeof code === "string" && CODE.test(code) ? code : "unknown" };
  });
}

function mark(out: SafeError): SafeError {
  produced.add(out);
  return out;
}

function serialise(value: unknown, depth: number, seen: Set<object>, withheld: string[]): SafeError {
  if (value === null || value === undefined) return mark({ type: String(value) });
  if (typeof value !== "object" && typeof value !== "function") {
    // A thrown string or number: its content is unknown, so only its kind is logged.
    if (typeof value === "string" && value !== "") withheld.push(value);
    return mark({ type: typeof value });
  }
  if (isSafeError(value)) return value;
  const obj = value as Record<string, unknown>;
  const type = className(obj);
  if (seen.has(obj)) return mark({ type, truncated: true });
  if (depth > SAFE_ERROR_MAX_DEPTH) return mark({ type, truncated: true });
  seen.add(obj);

  const out: SafeError = { type };
  const code = obj.code;
  if (typeof code === "number" && Number.isFinite(code)) out.code = code;
  else if (typeof code === "string" && CODE.test(code)) out.code = code;
  if (typeof obj.statusCode === "number") out.statusCode = obj.statusCode;
  else if (typeof obj.status === "number") out.statusCode = obj.status;

  if (messageIsSafe(obj)) {
    out.message = (obj.message as string).slice(0, MAX_MESSAGE);
  } else if (typeof obj.message === "string" && obj.message !== "") {
    withheld.push(obj.message);
  }
  if (isDatabaseError(obj)) {
    for (const key of ["constraint", "table", "column", "schema", "dataType"] as const) {
      const name = pick(obj, key, IDENTIFIER);
      if (name) out[key] = name;
    }
    const severity = pick(obj, "severity", /^[A-Z]{1,16}$/);
    if (severity) out.severity = severity;
    const routine = pick(obj, "routine", /^[A-Za-z0-9_]{1,64}$/);
    if (routine) out.routine = routine;
  }
  const syscall = pick(obj, "syscall", /^[a-z_]{1,32}$/);
  if (syscall) out.syscall = syscall;
  const zodIssues = issues(obj.issues);
  if (zodIssues) out.issues = zodIssues;
  const stack = frames(obj, type);
  if (stack) out.stack = stack;

  if ("cause" in obj && obj.cause !== undefined) out.cause = serialise(obj.cause, depth + 1, seen, withheld);
  if (Array.isArray(obj.errors)) {
    out.errors = obj.errors.slice(0, MAX_AGGREGATE).map((e: unknown) => serialise(e, depth + 1, seen, withheld));
  }
  seen.delete(obj);
  return mark(out);
}

/** The allow-listed form of any thrown value. */
export function safeError(value: unknown): SafeError {
  return serialise(value, 0, new Set(), []);
}

/**
 * The allow-listed form plus the messages that were withheld, so a caller can make sure none of them reaches the log
 * by another route (a log message built from `err.message`).
 */
export function safeErrorWithWithheld(value: unknown): { safe: SafeError; withheld: string[] } {
  const withheld: string[] = [];
  const safe = serialise(value, 0, new Set(), withheld);
  return { safe, withheld };
}
