// el-GR display formats and input parsers (SPEC §10). Deterministic: no dependence on the runtime's ICU data, so web,
// API and tests produce identical strings. Separators are plain spaces (U+0020), exactly as written in SPEC §10.
import { dayOfWeek, isIsoDate, timeInAthens, todayInAthens } from "./dates.js";

const WEEKDAYS = ["Κυριακή", "Δευτέρα", "Τρίτη", "Τετάρτη", "Πέμπτη", "Παρασκευή", "Σάββατο"] as const;
const MONTHS_GENITIVE = [
  "Ιανουαρίου",
  "Φεβρουαρίου",
  "Μαρτίου",
  "Απριλίου",
  "Μαΐου",
  "Ιουνίου",
  "Ιουλίου",
  "Αυγούστου",
  "Σεπτεμβρίου",
  "Οκτωβρίου",
  "Νοεμβρίου",
  "Δεκεμβρίου",
] as const;

const TIME = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/;

/** A civil date `YYYY-MM-DD` as is; an ISO instant as its Europe/Athens civil date. */
function civilDate(value: string): string {
  if (isIsoDate(value)) return value;
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) throw new RangeError(`Not a date: ${JSON.stringify(value)}`);
  return todayInAthens(instant);
}

/** `14/12/2026`. Accepts `YYYY-MM-DD` or an ISO instant (shown in Athens time). */
export function formatDate(value: string): string {
  const [y, m, d] = civilDate(value).split("-");
  return `${d}/${m}/${y}`;
}

/** `14/12`. */
export function formatDateShort(value: string): string {
  const [, m, d] = civilDate(value).split("-");
  return `${d}/${m}`;
}

/** `Δευτέρα 14 Δεκεμβρίου 2026`. */
export function formatDateLong(value: string): string {
  const date = civilDate(value);
  const [y, m, d] = date.split("-");
  return `${WEEKDAYS[dayOfWeek(date)]} ${Number(d)} ${MONTHS_GENITIVE[Number(m) - 1]} ${y}`;
}

/** `14:05` (24-hour). Accepts `HH:mm`, `HH:mm:ss` or an ISO instant (shown in Athens time). */
export function formatTime(value: string): string {
  const match = TIME.exec(value);
  if (match) return `${match[1]}:${match[2]}`;
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) throw new RangeError(`Not a time: ${JSON.stringify(value)}`);
  return timeInAthens(instant);
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function requireInteger(name: string, value: number): void {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${name} must be an integer: ${value}`);
}

/** `1.234,50 €` from 123 450 cents; `{ whole: true }` rounds to euros (`1.235 €`). */
export function formatMoney(cents: number, options: { whole?: boolean } = {}): string {
  requireInteger("cents", cents);
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  if (options.whole) return `${sign}${groupThousands(String(Math.floor((abs + 50) / 100)))} €`;
  const euros = Math.floor(abs / 100);
  const rest = abs % 100;
  return `${sign}${groupThousands(String(euros))},${String(rest).padStart(2, "0")} €`;
}

/** Duration: `15′`, `1 ώ`, `1 ώ 15′`; zero is `0′`. */
export function formatMinutes(minutes: number): string {
  requireInteger("minutes", minutes);
  const sign = minutes < 0 ? "-" : "";
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const rest = abs % 60;
  if (hours === 0) return `${sign}${rest}′`;
  return rest === 0 ? `${sign}${hours} ώ` : `${sign}${hours} ώ ${rest}′`;
}

/** Minutes as decimal hours: `19,83 ώ` (two decimals when not whole), `1 ώ`, `0 ώ`. */
export function formatHours(minutes: number): string {
  requireInteger("minutes", minutes);
  const sign = minutes < 0 ? "-" : "";
  const hundredths = Math.round((Math.abs(minutes) * 100) / 60);
  const whole = Math.floor(hundredths / 100);
  const fraction = hundredths % 100;
  const text = groupThousands(String(whole)) + (fraction === 0 ? "" : `,${String(fraction).padStart(2, "0")}`);
  return `${sign}${text} ώ`;
}

const MONEY_GROUPED = /^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/;
const MONEY_PLAIN = /^\d+(?:,\d{1,2})?$/;
const MONEY_DECIMAL_POINT = /^\d+\.\d{1,2}$/;

/**
 * Greek money input to cents: `1.200,00` → 120 000, `1200` → 120 000, `12,5` → 1 250, an optional trailing `€`.
 * Returns null for anything else, including negative amounts and text.
 */
export function parseMoneyInput(input: string): number | null {
  const s = input.trim().replace(/€$/, "").replace(/[\s\u00a0\u202f]/g, "");
  let normalised: string;
  if (MONEY_GROUPED.test(s)) normalised = s.replace(/\./g, "");
  else if (MONEY_PLAIN.test(s)) normalised = s;
  else if (MONEY_DECIMAL_POINT.test(s)) normalised = s.replace(".", ",");
  else return null;
  const [euros = "0", fraction = ""] = normalised.split(",");
  const cents = Number(euros) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

const DATE_INPUT = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;

/** `dd/mm/yyyy` (also `d/m/yyyy`, `.` or `-` separators) to `YYYY-MM-DD`; null for a date that does not exist. */
export function parseDateInput(input: string): string | null {
  const match = DATE_INPUT.exec(input.trim());
  if (!match) return null;
  const [, day = "", month = "", year = ""] = match;
  const iso = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}
