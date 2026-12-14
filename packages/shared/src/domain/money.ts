// Time and money rules (SPEC §3.1, §4.3). Money is integer cents; rates are cents per hour.

const TIME = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;

function requireNonNegativeInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 0) throw new RangeError(`${name} must be a non-negative integer: ${value}`);
}

/** Amount of an event: round_half_up(minutes × rate / 60). */
export function eventAmountCents(minutes: number, rateCents: number): number {
  requireNonNegativeInteger("minutes", minutes);
  requireNonNegativeInteger("rateCents", rateCents);
  return Math.floor((minutes * rateCents + 30) / 60);
}

/** Minutes since midnight of a `HH:mm` (or `HH:mm:ss`) time. */
export function minutesOfDay(time: string): number {
  const match = TIME.exec(time);
  if (!match) throw new RangeError(`Not a valid time (HH:mm): ${JSON.stringify(time)}`);
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Duration of a from–to range in minutes (`end − start`); negative or zero when the end is not after the start. */
export function minutesBetween(start: string, end: string): number {
  return minutesOfDay(end) - minutesOfDay(start);
}

/** Default VAT rate in basis points (24 %). */
export const DEFAULT_VAT_RATE_BP = 2400;

/** Gross amount of a recorded invoice: round_half_up(net × (1 + VAT)). */
export function grossCents(netCents: number, vatRateBp: number = DEFAULT_VAT_RATE_BP): number {
  requireNonNegativeInteger("netCents", netCents);
  requireNonNegativeInteger("vatRateBp", vatRateBp);
  return Math.floor((netCents * (10_000 + vatRateBp) + 5_000) / 10_000);
}

export type InvoiceStatusKey = "unpaid" | "partial" | "paid";

/** Invoice status is derived, never stored: unpaid (paid = 0), partial (0 < paid < gross), paid (paid ≥ gross). */
export function invoiceStatus(paidCents: number, grossCentsValue: number): InvoiceStatusKey {
  if (paidCents <= 0) return "unpaid";
  if (paidCents < grossCentsValue) return "partial";
  return "paid";
}
