// What a person types in "Καθαρό €" and "Ποσό" becomes integer cents without floating-point arithmetic: the digits are read
// as text by the shared parser (`parseMoneyInput`: euros and cents are separate integers, `Number(euros) * 100 + cents`).
// This module adds the rules of a money field of Οικονομικά on top of it and names the fault, so the field can say it.
//
// Rules: a comma or a dot may separate the decimals (`12,5`, `12.50`); a dot followed by exactly three digits groups
// thousands (`1.200` is 1 200 euros, `1.200,50` is 1 200,50); at most two decimals; no sign; digits only; a trailing `€`
// and spaces are ignored; zero is refused; above the integer column of the API (`MAX_STORED_CENTS`) is refused before
// any request.
import { DEFAULT_VAT_RATE_BP, MAX_STORED_CENTS, formatMoney, grossCents, parseMoneyInput } from "@nomodesk/shared";

export type MoneyFault = "empty" | "negative" | "format" | "decimals" | "zero" | "tooLarge";

export type MoneyParse = { ok: true; cents: number } | { ok: false; fault: MoneyFault };

/** More than two digits after a decimal comma, or four and more after a decimal point (three would group thousands, except after a lone zero: `0.005` is not 5 euros). */
const TOO_MANY_DECIMALS = /(?:,\d{3,}|^\d+\.\d{4,}|^0\.\d{3})$/;

export function parseAmount(text: string): MoneyParse {
  const trimmed = text.replace(/[\s  ]/g, "");
  if (trimmed === "") return { ok: false, fault: "empty" };
  if (/^[-−–]/.test(trimmed)) return { ok: false, fault: "negative" };
  const bare = trimmed.replace(/€$/, "");
  if (bare === "") return { ok: false, fault: "empty" };
  if (TOO_MANY_DECIMALS.test(bare)) return { ok: false, fault: "decimals" };
  const cents = parseMoneyInput(bare);
  if (cents === null) return { ok: false, fault: "format" };
  if (cents < 1) return { ok: false, fault: "zero" };
  if (cents > MAX_STORED_CENTS) return { ok: false, fault: "tooLarge" };
  return { ok: true, cents };
}

/** The key under `finance.errors` for a fault. */
export const FAULT_KEY: Record<MoneyFault, "amountEmpty" | "amountNegative" | "amountFormat" | "amountDecimals" | "amountZero" | "amountTooLarge"> = {
  empty: "amountEmpty",
  negative: "amountNegative",
  format: "amountFormat",
  decimals: "amountDecimals",
  zero: "amountZero",
  tooLarge: "amountTooLarge",
};

/**
 * Gross of a net amount at the default VAT rate, with the shared rule; null when the gross would not fit the amount the API
 * stores (the form then shows no preview and lets the API answer).
 */
export function grossPreview(netCents: number): number | null {
  const gross = grossCents(netCents, DEFAULT_VAT_RATE_BP);
  return gross > MAX_STORED_CENTS ? null : gross;
}

/** The default VAT rate as a percentage for display: 2400 basis points is 24. */
export const DEFAULT_VAT_PERCENT = DEFAULT_VAT_RATE_BP / 100;

/** Cents as the text a money field takes (`99200` becomes `992,00`): the display format without the euro sign. */
export function centsToInput(cents: number): string {
  return formatMoney(cents).replace(/\s?€$/, "");
}
