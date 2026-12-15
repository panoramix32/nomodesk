// The hourly rate of a user, typed in euros and sent as integer cents. The text is read by the money parser of Οικονομικά
// (`parseAmount`, built on the shared `parseMoneyInput`): no floating-point arithmetic, `1.500` is 1 500 euros, `12,5` is
// 12,50. The one difference: a rate of zero is allowed (a secretary logs time that is not billed), an invoice is not.
import { formatMoney } from "@nomodesk/shared";
import { parseAmount, type MoneyFault } from "@/features/finance/money";

export type RateFault = Exclude<MoneyFault, "zero">;

export type RateParse = { ok: true; cents: number } | { ok: false; fault: RateFault };

export function parseRate(text: string): RateParse {
  const parsed = parseAmount(text);
  if (parsed.ok) return parsed;
  if (parsed.fault === "zero") return { ok: true, cents: 0 };
  return { ok: false, fault: parsed.fault };
}

/** Cents as the text the rate field starts with: `11000` becomes `110,00`, zero an empty field. */
export function rateToInput(cents: number): string {
  if (cents === 0) return "";
  return formatMoney(cents).replace(/\s?€$/, "");
}

/** What the table shows: `110,00 €`, or null for no rate (the cell then shows a dash). */
export function rateText(cents: number): string | null {
  return cents === 0 ? null : formatMoney(cents);
}

/** The key under `settingsUsers.rate.errors` for a fault. */
export const RATE_FAULT_KEY: Record<RateFault, string> = {
  empty: "empty",
  negative: "negative",
  format: "format",
  decimals: "decimals",
  tooLarge: "tooLarge",
};
