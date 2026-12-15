// The only shape in which an error reaches the log (SPEC §2.4, §11). A database error carries the values of the
// statement that failed: drizzle's DrizzleQueryError has the SQL and the bound parameters in `message`, `query` and
// `params`; pg's DatabaseError copies values into `message` (`invalid input syntax for type uuid: "…"`) and `detail`
// (`Key (email)=(…) already exists`). In a law office those values are client names, e-mail addresses, tax numbers,
// search text and the text of privileged notes. So an error is reduced to an allow-list: its class, a stable code
// (SQLSTATE, Node or problem code), the object names pg reports (constraint, table, column, never a value), the stack
// frames without the first line (which repeats the message), and the message only for error classes whose message our
// code or the runtime builds from non-user text. The same applies along `cause` and AggregateError's `errors`, with a
// depth limit and protection against cycles. Everything else is dropped, whatever it is called.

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

/** Error classes whose message is built by our code or the runtime from names and codes, never from user values. */
const SAFE_MESSAGE_NAMES: ReadonlySet<string> = new Set(["AppError", "AuditEntryError", "ConfigError", "SeedRefusedError"]);
const SAFE_MESSAGE_PROTOTYPES: ReadonlySet<object> = new Set([
  Error.prototype,
  TypeError.prototype,
  RangeError.prototype,
  ReferenceError.prototype,
  AggregateError.prototype,
]);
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
  const proto = Object.getPrototypeOf(value) as object | null;
  const name = value.name;
  // Node's system errors (ECONNREFUSED …) sit on a hidden prototype whose constructor is still Error.
  const ctor = (proto as { constructor?: { prototype?: object } } | null)?.constructor?.prototype;
  const known =
    (proto !== null && SAFE_MESSAGE_PROTOTYPES.has(proto)) ||
    (ctor !== undefined && SAFE_MESSAGE_PROTOTYPES.has(ctor)) ||
    (value instanceof Error && typeof name === "string" && SAFE_MESSAGE_NAMES.has(name)) ||
    (typeof value.code === "string" && value.code.startsWith("FST_ERR_"));
  if (!known || typeof value.message !== "string") return false;
  return !DATABASE_TEXT.test(value.message);
}

function pick(value: Record<string, unknown>, key: string, pattern: RegExp): string | undefined {
  const member = value[key];
  return typeof member === "string" && pattern.test(member) ? member : undefined;
}

/** The stack frames only: the first line (and any continuation of a multi-line message) is replaced by the class. */
function frames(stack: unknown, type: string): string | undefined {
  if (typeof stack !== "string") return undefined;
  const lines = stack.split("\n").filter((line) => /^\s+at\s/.test(line)).slice(0, MAX_FRAMES);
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
  const stack = frames(obj.stack, type);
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
