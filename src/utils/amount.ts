import type { Cell } from "../types.js";

/** Rounds to 2 decimals (kuruş, the minor unit of TRY), away from floating point noise. */
export function round2(n: number): number {
  const r = Math.round((Math.abs(n) + Number.EPSILON) * 100) / 100;
  return n < 0 ? -r : r;
}

const CURRENCY_TOKENS = /(?:TRY|TL|YTL|USD|EUR|GBP|CHF|[₺$€£])/gi;

/**
 * Parses an amount as printed in Turkish statements.
 *
 * Accepts `1.234,56`, `-1.234,56`, `1.234,56-` (trailing minus), `+50,00`, `(1.234,56)`,
 * `1.234,56 TL`, `₺1.234,56`, `1,234.56`, `1234.56` and Excel numbers.
 *
 * When only one separator appears it is read the Turkish way: a comma is the decimal
 * separator; a dot followed by exactly three digits is a thousands separator
 * (`1.234` → 1234), otherwise it is a decimal point (`12.5` → 12.5).
 */
export function parseAmount(value: Cell | undefined): number | undefined {
  if (value === null || value === undefined || typeof value === "boolean") return undefined;
  if (value instanceof Date) return undefined;
  if (typeof value === "number") return Number.isFinite(value) ? round2(value) : undefined;

  let s = value.replace(CURRENCY_TOKENS, "").replace(/[\s ']/g, "");
  if (s === "") return undefined;

  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (/^[-+−]/.test(s)) {
    negative = negative !== (s[0] === "-" || s[0] === "−");
    s = s.slice(1);
  } else if (/[-+]$/.test(s)) {
    negative = negative !== s.endsWith("-");
    s = s.slice(0, -1);
  }
  if (!/^\d[\d.,]*$/.test(s) || /[.,]$/.test(s)) return undefined;

  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  let normalized: string;
  if (lastDot >= 0 && lastComma >= 0) {
    // Both present: whichever comes last is the decimal separator.
    const [thousands, decimal] = lastComma > lastDot ? [".", ","] : [",", "."];
    normalized = s.split(thousands).join("").replace(decimal, ".");
  } else if (lastComma >= 0) {
    const parts = s.split(",");
    normalized =
      parts.length === 2
        ? `${parts[0]}.${parts[1]}`
        : parts.every((p, i) => i === 0 || p.length === 3)
          ? parts.join("") // 1,234,567 (English thousands, no decimals)
          : "";
  } else if (lastDot >= 0) {
    const parts = s.split(".");
    const allGroupsOfThree = parts.slice(1).every((p) => p.length === 3);
    normalized = allGroupsOfThree ? parts.join("") : parts.length === 2 ? s : "";
  } else {
    normalized = s;
  }
  if (normalized === "") return undefined;

  const n = Number(normalized);
  if (!Number.isFinite(n)) return undefined;
  return round2(negative ? -n : n);
}

/** Regex source for an amount token in PDF text: `1.234,56`, `-50,00`, `1.234,56-`, `+12,00 TL`. */
export const AMOUNT_TOKEN = String.raw`[-+]?\d{1,3}(?:\.\d{3})*,\d{2}[-+]?(?:\s?(?:TL|TRY|USD|EUR|GBP))?`;
